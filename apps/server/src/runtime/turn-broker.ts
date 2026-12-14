import { randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ArtifactKind, ProvenanceSource, SearchSettings, SpaceId } from '@liberty/domain';
import { isArtifactKind } from '@liberty/domain';
import type { ArtifactHunk, LiberPort, SkillProgramCapability, TurnTicket, VfsPath } from '@liberty/engine/ports';
import type { ArtifactTouchedEvent, BrowserFrameEvent, ExternalActionDraft, ModelBackend } from '@liberty/liber';
import type { BrowserManager } from '../browser';
import type { ChatProposer } from '../decisions/chat-proposal';
import type { ConnectorReaders } from '../integrations';
import { createPublicFetcher, type PageFetcher } from '../research/net';
import { runDeepResearch } from '../research/deep';
import { verifiedArtifactCreate, verifiedArtifactPatch } from './artifact-ops';
import { registerBrowserCapabilities } from './browser-caps';
import { registerConnectorCapabilities } from './connector-caps';
import {
  type ExtractSchema,
  type QuarantinedExtractRequest,
  type QuarantinedExtractResult,
  runQuarantinedExtract,
} from './camel-extract';
import {
  asRecord,
  BadCapabilityInput,
  CapabilityRegistry,
  optBool,
  optInt,
  optStr,
  reqStr,
} from './capability-registry';
import {
  type ResolveSearchProviders,
  resolveWebSearchProviders,
  runWebFetchUrl,
  runWebSearchQuery,
} from './web-ops';

export class BrokerError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'BrokerError';
  }
}

interface StoredHandle {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly text: string;
  readonly observedAt: string;
  readonly source: ProvenanceSource;
}

export interface TurnBrokerDeps {
  readonly port: LiberPort;
  readonly ticket?: TurnTicket;
  readonly backends?: () => readonly ModelBackend[];
  readonly searchSettings?: () => SearchSettings;
  readonly searchProviders?: ResolveSearchProviders;
  readonly pageFetcher?: PageFetcher;
  readonly extractFn?: (req: QuarantinedExtractRequest, signal: AbortSignal) => Promise<QuarantinedExtractResult>;
  readonly proposeExternalAction?: ChatProposer;
  readonly connectorReaders?: ConnectorReaders;
  readonly browserManager?: BrowserManager;
  readonly spaceId?: SpaceId | null;
  readonly promptText?: string;
  readonly initialExternalTainted?: boolean;
  readonly allowedCapabilityGrants?: readonly SkillProgramCapability[];
  readonly maxSubcalls?: number;
  readonly signal?: AbortSignal;
  readonly onArtifactTouched?: (ev: ArtifactTouchedEvent) => void;
  readonly onBrowserFrame?: (ev: BrowserFrameEvent) => void;
  readonly onBrowserSessionOpened?: (sessionId: string) => void;
  readonly onProposalEmitted?: (decisionId: string) => void;
}

export interface TurnBroker {
  readonly registry: CapabilityRegistry<BrokerExecContext>;
  readonly readPrivateData: boolean;
  readonly externalTainted: boolean;
  readonly rawExternalExposed: boolean;
  readonly artifactsTouched: readonly ArtifactTouchedEvent[];
  readonly proposalsEmitted: readonly string[];
  readonly socketPath: string | null;
  listen(socketPath?: string): Promise<string>;
  call(method: string, params: unknown): Promise<unknown>;
  dispose(): Promise<void>;
}

interface BrokerExecContext {
  readonly signal: AbortSignal;
}

const DEFAULT_MAX_SUBCALLS = 32;
const CLIP_RAW_FETCH_CHARS = 32_000;
const URL_IN_PROMPT_RE = /https?:\/\/[^\s"'<>)\]]+/gi;
const TERM_TOKEN_RE = /[a-z0-9]{4,}/gi;

function extractPromptGrounding(promptText: string): {
  readonly urls: ReadonlySet<string>;
  readonly rawUrls: ReadonlySet<string>;
  readonly terms: ReadonlySet<string>;
} {
  const urls = new Set<string>();
  const rawUrls = new Set<string>();
  const terms = new Set<string>();

  for (const match of promptText.matchAll(URL_IN_PROMPT_RE)) {
    const cleaned = match[0].replace(/[.,;:!?)]+$/, '');
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        urls.add(`${parsed.origin}${parsed.pathname}`);
        rawUrls.add(parsed.href);
      }
    } catch {
      // Ignore malformed prompt strings that aren't valid URLs.
    }
  }
  for (const match of promptText.matchAll(TERM_TOKEN_RE)) {
    terms.add(match[0].toLowerCase());
  }
  return { urls, rawUrls, terms };
}

function parseSourcesParam(raw: unknown): readonly ProvenanceSource[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) throw new BadCapabilityInput('sources must be an array');
  return raw.slice(0, 30).map((entry, idx) => {
    const rec = asRecord(entry, `sources[${String(idx)}]`);
    const url = reqStr(rec['url'], `sources[${String(idx)}].url`);
    const title = optStr(rec['title'], `sources[${String(idx)}].title`) ?? url;
    const statusRaw = rec['status'];
    const status = statusRaw === 'failed' || statusRaw === 'unread' ? statusRaw : 'read';
    const observedAt = optStr(rec['observedAt'], `sources[${String(idx)}].observedAt`) ?? null;
    return { url, title, status, observedAt };
  });
}

function parseHunksParam(raw: unknown): readonly ArtifactHunk[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new BadCapabilityInput('hunks must be a non-empty array');
  }
  return raw.map((entry, idx) => {
    const rec = asRecord(entry, `hunks[${String(idx)}]`);
    const find = reqStr(rec['find'], `hunks[${String(idx)}].find`);
    if (typeof rec['replace'] !== 'string') {
      throw new BadCapabilityInput(`hunks[${String(idx)}].replace must be a string`);
    }
    return { find, replace: rec['replace'] };
  });
}

function assertVfsPath(raw: unknown, field = 'path'): VfsPath {
  const path = reqStr(raw, field);
  if (!path.startsWith('/')) throw new BadCapabilityInput(`${field} must start with "/"`);
  return path as VfsPath;
}

function defaultSocketTarget(brokerId: string): { readonly socketPath: string; readonly autoDir: string | null } {
  if (process.platform === 'win32') {
    return { socketPath: `\\\\.\\pipe\\liberty-broker-${brokerId}`, autoDir: null };
  }
  const autoDir = join(tmpdir(), `liberty-broker-${brokerId}`);
  return { socketPath: join(autoDir, 'broker.sock'), autoDir };
}

export function createTurnBroker(deps: TurnBrokerDeps): TurnBroker {
  const brokerId = randomUUID().slice(0, 12);
  const maxSubcalls = deps.maxSubcalls ?? DEFAULT_MAX_SUBCALLS;
  const searchSettings = deps.searchSettings?.() ?? {
    searxngUrl: '',
    overpassUrl: '',
    tavilyApiKey: '',
    serperApiKey: '',
    braveApiKey: '',
  };
  const fetcher = deps.pageFetcher ?? createPublicFetcher();
  const extractFn: NonNullable<TurnBrokerDeps['extractFn']> =
    deps.extractFn ??
    ((req, signal) => runQuarantinedExtract({ backends: deps.backends ?? (() => []) }, req, signal));
  const grounded = extractPromptGrounding(deps.promptText ?? '');
  const handles = new Map<string, StoredHandle>();
  const touched: ArtifactTouchedEvent[] = [];
  const emittedProposals: string[] = [];

  let readPrivateData = false;
  let externalTainted = deps.initialExternalTainted ?? false;
  let rawExternalExposed = false;
  let subcallCount = 0;

  let server: Server | null = null;
  let currentSocketPath: string | null = null;
  let ownedSocketDir: string | null = null;
  const activeSockets = new Set<Socket>();

  const assertOutboundAllowed = (kind: 'search' | 'fetch', target: string): void => {
    if (!(readPrivateData && externalTainted)) return;
    if (kind === 'fetch') {
      let parsed: URL;
      try {
        parsed = new URL(target);
      } catch {
        throw new BadCapabilityInput('Invalid URL');
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new BadCapabilityInput('URL must use http or https');
      }
      const key = `${parsed.origin}${parsed.pathname}`;
      if (!grounded.urls.has(key)) {
        throw new BrokerError(
          'camel_egress_guard',
          `camel_egress_guard: outbound web.fetch to "${key}" blocked because session already mixed private data and external content and this URL was not grounded in the user prompt`,
        );
      }
      if (parsed.search && !grounded.rawUrls.has(parsed.href)) {
        const queryTokens = [...parsed.search.matchAll(TERM_TOKEN_RE)].map((m) => m[0].toLowerCase());
        if (queryTokens.some((t) => !grounded.terms.has(t))) {
          throw new BrokerError(
            'camel_egress_guard',
            'camel_egress_guard: outbound web.fetch query parameters contain ungrounded terms after reading private and external data',
          );
        }
      }
      return;
    }

    const queryTokens = [...target.matchAll(TERM_TOKEN_RE)].map((m) => m[0].toLowerCase());
    if (queryTokens.length === 0 || queryTokens.some((t) => !grounded.terms.has(t))) {
      throw new BrokerError(
        'camel_egress_guard',
        'camel_egress_guard: outbound web.search blocked after reading both private and external data unless every query term is grounded in the user prompt',
      );
    }
  };

  const registry = new CapabilityRegistry<BrokerExecContext>();

  registry.register({
    name: 'web.search',
    scope: 'web',
    trust: 'read_external',
    summary: 'Search the web and return titles, URLs, and short snippets.',
    paramsHint: '{ query, limit? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      return {
        query: reqStr(r['query'], 'query'),
        limit: optInt(r['limit'], 'limit', 1, 10) ?? 5,
      };
    },
    execute: async (input, ctx) => {
      assertOutboundAllowed('search', input.query);
      externalTainted = true;
      rawExternalExposed = true;
      const providers = deps.searchProviders
        ? deps.searchProviders(searchSettings, ctx.signal)
        : resolveWebSearchProviders(searchSettings);
      const res = await runWebSearchQuery(providers, input.query, input.limit, ctx.signal);
      if (res.hits.length === 0 && res.error) {
        return { ok: false, hits: [], error: res.error };
      }
      return { ok: true, hits: res.hits, observedAt: res.observedAt };
    },
  });

  registry.register({
    name: 'web.fetch',
    scope: 'web',
    trust: 'read_external',
    summary: 'Fetch a public web page; returns an opaque handle by default or raw text when raw=true.',
    paramsHint: '{ url, raw? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      return {
        url: reqStr(r['url'], 'url'),
        raw: optBool(r['raw'], 'raw') ?? false,
      };
    },
    execute: async (input, ctx) => {
      assertOutboundAllowed('fetch', input.url);
      externalTainted = true;
      const fetched = await runWebFetchUrl(fetcher, input.url, ctx.signal);
      const handle = `h_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      handles.set(handle, {
        id: handle,
        url: fetched.finalUrl,
        title: fetched.title,
        text: fetched.text,
        observedAt: fetched.observedAt,
        source: fetched.source,
      });
      if (!input.raw) {
        return {
          handle,
          url: fetched.finalUrl,
          status: fetched.status,
          contentType: fetched.contentType,
          bytes: Buffer.byteLength(fetched.text, 'utf8'),
          observedAt: fetched.observedAt,
        };
      }
      rawExternalExposed = true;
      return {
        handle,
        url: fetched.finalUrl,
        status: fetched.status,
        contentType: fetched.contentType,
        title: fetched.title,
        text: fetched.text.slice(0, CLIP_RAW_FETCH_CHARS),
        truncated: fetched.truncated || fetched.text.length > CLIP_RAW_FETCH_CHARS,
        observedAt: fetched.observedAt,
      };
    },
  });

  registry.register({
    name: 'research.deep',
    scope: 'web',
    trust: 'read_external',
    summary: 'Run iterative multi-hop deep research (decompose -> parallel search/fetch -> gap-check follow-up -> cited Markdown report).',
    paramsHint: '{ goal, focus?, urls?, maxHops?, maxPagesPerHop? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      const goal = reqStr(r['goal'], 'goal').slice(0, 2000);
      const focus = optStr(r['focus'], 'focus')?.slice(0, 200);
      let urls: string[] | undefined;
      if (r['urls'] !== undefined) {
        if (!Array.isArray(r['urls'])) throw new BadCapabilityInput('urls must be an array');
        urls = r['urls'].slice(0, 6).map((u, idx) => reqStr(u, `urls[${String(idx)}]`));
      }
      const maxHops = optInt(r['maxHops'], 'maxHops', 1, 3);
      const maxPagesPerHop = optInt(r['maxPagesPerHop'], 'maxPagesPerHop', 1, 6);
      return {
        goal,
        ...(focus ? { focus } : {}),
        ...(urls && urls.length > 0 ? { urls } : {}),
        ...(maxHops !== undefined ? { maxHops } : {}),
        ...(maxPagesPerHop !== undefined ? { maxPagesPerHop } : {}),
      };
    },
    execute: async (input, ctx) => {
      assertOutboundAllowed('search', input.goal);
      for (const u of input.urls ?? []) {
        assertOutboundAllowed('fetch', u);
      }
      externalTainted = true;
      rawExternalExposed = true;
      const res = await runDeepResearch(
        input,
        {
          searchSettings: () => searchSettings,
          ...(deps.searchProviders ? { searchProviders: deps.searchProviders } : {}),
          pageFetcher: fetcher,
        },
        ctx.signal,
      );
      return {
        ok: res.ok,
        title: res.title,
        summary: res.summary,
        markdown: res.markdown,
        hops: res.hops,
        sources: res.sources,
        gapsIdentified: res.gapsIdentified,
      };
    },
  });

  registry.register({
    name: 'extract',
    scope: 'extract',
    trust: 'quarantined_extract',
    summary: 'Run a tool-less quarantined structured extraction against a fetched handle or raw text.',
    paramsHint: '{ handle? | text?, instruction, schema }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      const handle = optStr(r['handle'], 'handle');
      const text = optStr(r['text'], 'text');
      if (!handle && !text) throw new BadCapabilityInput('extract requires either handle or text');
      const instruction = reqStr(r['instruction'], 'instruction');
      if (typeof r['schema'] !== 'object' && typeof r['schema'] !== 'string') {
        throw new BadCapabilityInput('schema is required');
      }
      return {
        ...(handle ? { handle } : {}),
        ...(text ? { text } : {}),
        instruction,
        schema: r['schema'] as ExtractSchema,
      };
    },
    execute: (input, ctx) => {
      let sourceText = input.text;
      if (input.handle) {
        const stored = handles.get(input.handle);
        if (!stored) throw new BadCapabilityInput(`Unknown external handle "${input.handle}"`);
        sourceText = stored.text;
      }
      return extractFromText(sourceText ?? '', input.instruction, input.schema, ctx.signal);
    },
  });

  const extractFromText = async (
    text: string,
    instruction: string,
    schema: ExtractSchema,
    signal: AbortSignal,
  ): Promise<QuarantinedExtractResult> => {
    externalTainted = true;
    const res = await extractFn({ text, instruction, schema }, signal);
    if (!res.primitiveOnly) {
      rawExternalExposed = true;
    }
    return res;
  };

  registry.register({
    name: 'vfs.ls',
    scope: 'vfs',
    trust: 'read_private',
    summary: 'List Liberty VFS entries under /spaces, /diary, /mirrors, /learn, or /memories.',
    paramsHint: '{ path }',
    parseInput: (raw) => ({ path: assertVfsPath(asRecord(raw)['path']) }),
    execute: async (input) => {
      readPrivateData = true;
      return deps.port.vfs.ls(input.path);
    },
  });

  registry.register({
    name: 'vfs.cat',
    scope: 'vfs',
    trust: 'read_private',
    summary: 'Read a Liberty VFS file.',
    paramsHint: '{ path, from?, to? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      const from = optInt(r['from'], 'from', 1, 100_000);
      const to = optInt(r['to'], 'to', 1, 100_000);
      return { path: assertVfsPath(r['path']), ...(from && to ? { range: { from, to } } : {}) };
    },
    execute: async (input) => {
      readPrivateData = true;
      return deps.port.vfs.cat(input.path, input.range);
    },
  });

  registry.register({
    name: 'vfs.rg',
    scope: 'vfs',
    trust: 'read_private',
    summary: 'Search across Liberty VFS files.',
    paramsHint: '{ pattern, path? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      return {
        pattern: reqStr(r['pattern'], 'pattern'),
        path: assertVfsPath(r['path'] ?? '/diary'),
      };
    },
    execute: async (input) => {
      readPrivateData = true;
      return deps.port.vfs.rg(input.pattern, input.path);
    },
  });

  registry.register({
    name: 'vfs.sql',
    scope: 'vfs',
    trust: 'read_private',
    summary: 'Run a read-only SQL query against Liberty VFS views.',
    paramsHint: '{ query }',
    parseInput: (raw) => ({ query: reqStr(asRecord(raw)['query'], 'query') }),
    execute: async (input) => {
      readPrivateData = true;
      return deps.port.vfs.sql(input.query);
    },
  });

  registry.register({
    name: 'vfs.search',
    scope: 'vfs',
    trust: 'read_private',
    summary: 'Search across live memories, decisions, clean artifacts, and past threads using stemmed & fuzzy search.',
    paramsHint: '{ query, spaceId?, limit? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      const query = reqStr(r['query'], 'query');
      const spaceId = optStr(r['spaceId'], 'spaceId') as SpaceId | undefined;
      const limit = optInt(r['limit'], 'limit', 1, 25);
      return { query, ...(spaceId ? { spaceId } : {}), ...(limit ? { limit } : {}) };
    },
    execute: async (input) => {
      readPrivateData = true;
      if (deps.port.archiveSearch) {
        return deps.port.archiveSearch(input.query, {
          ...(input.spaceId ? { spaceId: input.spaceId } : {}),
          ...(input.limit ? { limit: input.limit } : {}),
        });
      }
      return deps.port.vfs.rg(input.query, '/archive');
    },
  });

  registry.register({
    name: 'artifacts.list',
    scope: 'artifacts',
    trust: 'read_private',
    summary: 'List Library artifacts matching query, kind, or spaceId.',
    paramsHint: '{ q?, kind?, spaceId?, limit? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      const q = optStr(r['q'], 'q');
      const kindRaw = optStr(r['kind'], 'kind');
      const kind: ArtifactKind | undefined =
        kindRaw === undefined
          ? undefined
          : isArtifactKind(kindRaw)
            ? kindRaw
            : (() => {
                throw new BadCapabilityInput('Unknown artifact kind');
              })();
      const spaceId = optStr(r['spaceId'], 'spaceId') as SpaceId | undefined;
      const limit = optInt(r['limit'], 'limit', 1, 50);
      return { ...(q ? { q } : {}), ...(kind ? { kind } : {}), ...(spaceId ? { spaceId } : {}), ...(limit ? { limit } : {}) };
    },
    execute: async (input) => {
      readPrivateData = true;
      if (!deps.port.artifacts) throw new Error('Artifacts port unavailable');
      return deps.port.artifacts.list(input);
    },
  });

  registry.register({
    name: 'artifacts.read',
    scope: 'artifacts',
    trust: 'read_private',
    summary: 'Read a Library artifact by id.',
    paramsHint: '{ id }',
    parseInput: (raw) => ({ id: reqStr(asRecord(raw)['id'], 'id') }),
    execute: async (input) => {
      readPrivateData = true;
      if (!deps.port.artifacts) throw new Error('Artifacts port unavailable');
      const view = await deps.port.artifacts.read(input.id);
      if (view && view.label === 'external') {
        externalTainted = true;
        rawExternalExposed = true;
      }
      return view;
    },
  });

  registry.register({
    name: 'artifacts.save',
    scope: 'artifacts',
    trust: 'write_artifact',
    summary: 'Verify and create a Library artifact (live Split View updates automatically).',
    paramsHint: '{ kind, title, body, spaceId?, sources?, note? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      const kind = reqStr(r['kind'], 'kind');
      if (!isArtifactKind(kind)) throw new BadCapabilityInput('Unknown artifact kind');
      const title = reqStr(r['title'], 'title');
      if (typeof r['body'] !== 'string') throw new BadCapabilityInput('body must be a string');
      const rawSpace = r['spaceId'];
      const spaceId = rawSpace === undefined || rawSpace === null ? undefined : (reqStr(rawSpace, 'spaceId') as SpaceId);
      const sources = parseSourcesParam(r['sources']);
      const note = optStr(r['note'], 'note');
      return { kind, title, body: r['body'], spaceId, ...(sources ? { sources } : {}), ...(note ? { note } : {}) };
    },
    execute: async (input) => {
      if (!deps.port.artifacts) throw new Error('Artifacts port unavailable');
      return verifiedArtifactCreate(
        deps.port.artifacts,
        { ...input, spaceId: input.spaceId ?? deps.spaceId ?? null },
        {
          label: externalTainted ? 'external' : 'assistant',
          onTouched: (ev) => {
            touched.push(ev);
            deps.onArtifactTouched?.(ev);
          },
        },
      );
    },
  });

  registry.register({
    name: 'artifacts.patch',
    scope: 'artifacts',
    trust: 'write_artifact',
    summary: 'Verify and surgically patch an existing Library artifact at expectedRev.',
    paramsHint: '{ id, expectedRev, title?, hunks?, body?, sources?, note? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      const id = reqStr(r['id'], 'id');
      const expectedRev = optInt(r['expectedRev'], 'expectedRev', 1, 100_000);
      if (expectedRev === undefined) throw new BadCapabilityInput('expectedRev is required');
      const title = optStr(r['title'], 'title');
      const hunks = parseHunksParam(r['hunks']);
      const body = typeof r['body'] === 'string' ? r['body'] : undefined;
      if (!hunks && body === undefined && title === undefined && r['sources'] === undefined) {
        throw new BadCapabilityInput('patch requires hunks, body, title, or sources');
      }
      const sources = parseSourcesParam(r['sources']);
      const note = optStr(r['note'], 'note');
      return {
        id,
        expectedRev,
        ...(title ? { title } : {}),
        ...(hunks ? { hunks } : {}),
        ...(body !== undefined ? { body } : {}),
        ...(sources ? { sources } : {}),
        ...(note ? { note } : {}),
      };
    },
    execute: async (input) => {
      if (!deps.port.artifacts) throw new Error('Artifacts port unavailable');
      return verifiedArtifactPatch(deps.port.artifacts, input, {
        label: externalTainted ? 'external' : 'assistant',
        onTouched: (ev) => {
          touched.push(ev);
          deps.onArtifactTouched?.(ev);
        },
      });
    },
  });

  const proposeDraft = async (draft: ExternalActionDraft) => {
    if (!deps.proposeExternalAction || !deps.ticket) {
      return { ok: false, error: 'External action proposals are unavailable in this context.' };
    }
    const outcome = await deps.proposeExternalAction(deps.ticket, {
      toolCallId: `broker:${brokerId}:${String(subcallCount)}`,
      draft,
      cites: [],
    });
    if (outcome.kind === 'refused') return { ok: false, error: outcome.why };
    emittedProposals.push(outcome.id);
    deps.onProposalEmitted?.(outcome.id);
    return { ok: true, id: outcome.id, ...(outcome.summary ? { summary: outcome.summary } : {}) };
  };

  const storeBrokerHandle = (source: string, title: string, text: string, url?: string): string => {
    const handle = `h_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const observedAt = new Date().toISOString();
    const refUrl = url ?? `liberty://${source}`;
    handles.set(handle, {
      id: handle,
      url: refUrl,
      title,
      text,
      observedAt,
      source: { url: refUrl, title, observedAt, status: 'read' },
    });
    return handle;
  };

  registerConnectorCapabilities({
    readers: () => {
      if (!deps.connectorReaders) {
        throw new BrokerError('not_configured', 'Live connector readers are unavailable in this context');
      }
      return deps.connectorReaders;
    },
    markReadExternal: (exposeRaw) => {
      readPrivateData = true;
      externalTainted = true;
      if (exposeRaw) rawExternalExposed = true;
    },
    storeHandle: storeBrokerHandle,
    propose: proposeDraft,
    register: (def) => registry.register(def),
  });

  if (deps.browserManager) {
    const manager = deps.browserManager;
    registerBrowserCapabilities({
      manager: () => manager,
      assertOutboundAllowed: (url) => assertOutboundAllowed('fetch', url),
      markReadExternal: (exposeRaw) => {
        externalTainted = true;
        if (exposeRaw) rawExternalExposed = true;
      },
      storeHandle: storeBrokerHandle,
      extractWithHandle: (handle, instruction, schema, signal) => {
        const stored = handles.get(handle);
        if (!stored) throw new BadCapabilityInput(`Unknown external handle "${handle}"`);
        return extractFromText(stored.text, instruction, schema, signal);
      },
      extractFromText,
      ...(deps.onBrowserFrame ? { onFrame: deps.onBrowserFrame } : {}),
      ...(deps.onBrowserSessionOpened ? { onSessionOpened: deps.onBrowserSessionOpened } : {}),
      register: (def) => registry.register(def),
    });
  }

  registry.register({
    name: 'propose.action',
    scope: 'propose',
    trust: 'propose_only',
    summary: 'Stage a 1-tap owner Approval Card for an external write (never executes directly).',
    paramsHint: '{ operation, payload, provider?, account?, reason? }',
    parseInput: (raw) => {
      const r = asRecord(raw);
      const operation = reqStr(r['operation'], 'operation');
      const payload = asRecord(r['payload'], 'payload');
      const provider = optStr(r['provider'], 'provider');
      const account = optStr(r['account'], 'account');
      const reason = optStr(r['reason'], 'reason');
      return {
        operation,
        payload,
        ...(provider ? { provider } : {}),
        ...(account ? { account } : {}),
        ...(reason ? { reason } : {}),
      };
    },
    execute: (input) =>
      proposeDraft({
        operation: input.operation,
        payload: input.payload,
        ...(input.provider ? { provider: input.provider } : {}),
        ...(input.account ? { account: input.account } : {}),
        ...(input.reason ? { reason: input.reason } : {}),
      }),
  });

  const isMethodAllowedByGrants = (cap: { readonly name: string; readonly scope: string; readonly trust: string }, grants: readonly SkillProgramCapability[]): boolean => {
    for (const grant of grants) {
      switch (grant) {
        case 'vfs.read':
          if (cap.scope === 'vfs' || cap.name === 'artifacts.list' || cap.name === 'artifacts.read') return true;
          break;
        case 'web.read':
          if (cap.scope === 'web' || cap.scope === 'extract') return true;
          break;
        case 'connector.read':
          if (cap.scope === 'gmail' || cap.scope === 'gcal' || cap.scope === 'github' || cap.scope === 'discord' || cap.scope === 'zitemaker' || cap.scope === 'mcp') return true;
          break;
        case 'artifacts.write':
          if (cap.scope === 'artifacts') return true;
          break;
        case 'propose.action':
          if (cap.scope === 'propose') return true;
          break;
        case 'browser.read':
          if (cap.scope === 'browser') return true;
          break;
      }
    }
    return false;
  };

  const call = async (method: string, params: unknown): Promise<unknown> => {
    const cap = registry.get(method);
    if (!cap) throw new BrokerError('unknown_capability', `Unknown broker capability "${method}"`);
    if (deps.allowedCapabilityGrants !== undefined && !isMethodAllowedByGrants(cap, deps.allowedCapabilityGrants)) {
      throw new BrokerError(
        'capability_denied',
        `Compiled skill lacks capability grant for "${method}" (scope "${cap.scope}")`,
      );
    }
    subcallCount += 1;
    if (subcallCount > maxSubcalls) {
      throw new BrokerError('subcall_limit', `Broker subcall limit (${String(maxSubcalls)}) exceeded for this turn`);
    }
    const parsed = cap.parseInput(params ?? {});
    const signal = deps.signal ?? new AbortController().signal;
    return cap.execute(parsed, { signal });
  };

  const handleRpcLine = async (socket: Socket, line: string): Promise<void> => {
    let reqId: unknown = null;
    try {
      const msg = JSON.parse(line) as unknown;
      if (typeof msg !== 'object' || msg === null) throw new BadCapabilityInput('RPC message must be a JSON object');
      const rec = msg as Readonly<Record<string, unknown>>;
      reqId = rec['id'] ?? null;
      const method = reqStr(rec['method'], 'method');
      const result = await call(method, rec['params']);
      if (!socket.destroyed) socket.write(`${JSON.stringify({ id: reqId, ok: true, result })}\n`);
    } catch (err) {
      const code =
        err instanceof BrokerError
          ? err.code
          : err instanceof BadCapabilityInput
            ? 'bad_input'
            : 'execution_error';
      const message = err instanceof Error ? err.message : String(err);
      if (!socket.destroyed) socket.write(`${JSON.stringify({ id: reqId, ok: false, error: { code, message } })}\n`);
    }
  };

  const listen = (explicitPath?: string): Promise<string> => {
    if (server && currentSocketPath) return Promise.resolve(currentSocketPath);
    const chosen = explicitPath
      ? { socketPath: explicitPath, autoDir: null }
      : defaultSocketTarget(brokerId);
    if (chosen.autoDir) {
      mkdirSync(chosen.autoDir, { recursive: true, mode: 0o700 });
      ownedSocketDir = chosen.autoDir;
    } else if (process.platform !== 'win32') {
      mkdirSync(dirname(chosen.socketPath), { recursive: true, mode: 0o700 });
    }
    if (process.platform !== 'win32') {
      try {
        rmSync(chosen.socketPath, { force: true });
      } catch {
        // Ignore stale cleanup failures.
      }
    }

    return new Promise((resolve, reject) => {
      const srv = createServer((sock) => {
        activeSockets.add(sock);
        let buf = '';
        sock.setEncoding('utf8');
        sock.on('data', (chunk: string) => {
          buf += chunk;
          let nl = buf.indexOf('\n');
          while (nl !== -1) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (line) void handleRpcLine(sock, line);
            nl = buf.indexOf('\n');
          }
        });
        sock.on('close', () => activeSockets.delete(sock));
        sock.on('error', () => activeSockets.delete(sock));
      });
      srv.once('error', reject);
      srv.listen(chosen.socketPath, () => {
        srv.removeListener('error', reject);
        if (process.platform !== 'win32') {
          try {
            chmodSync(chosen.socketPath, 0o600);
          } catch {
            // Best effort mode restriction on Unix domain sockets.
          }
        }
        server = srv;
        currentSocketPath = chosen.socketPath;
        resolve(chosen.socketPath);
      });
    });
  };

  const dispose = async (): Promise<void> => {
    for (const sock of activeSockets) sock.destroy();
    activeSockets.clear();
    if (server) {
      const closing = server;
      server = null;
      await new Promise<void>((resolve) => closing.close(() => resolve()));
    }
    if (currentSocketPath && process.platform !== 'win32') {
      try {
        rmSync(currentSocketPath, { force: true });
      } catch {
        // Ignore unlink errors.
      }
    }
    currentSocketPath = null;
    if (ownedSocketDir) {
      try {
        rmSync(ownedSocketDir, { recursive: true, force: true });
      } catch {
        // Ignore temp dir cleanup errors.
      }
      ownedSocketDir = null;
    }
  };

  return {
    registry,
    get readPrivateData() {
      return readPrivateData;
    },
    get externalTainted() {
      return externalTainted;
    },
    get rawExternalExposed() {
      return rawExternalExposed;
    },
    get artifactsTouched() {
      return touched;
    },
    get proposalsEmitted() {
      return emittedProposals;
    },
    get socketPath() {
      return currentSocketPath;
    },
    listen,
    call,
    dispose,
  };
}
