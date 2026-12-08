import type { CardId, ConnectorId } from '@liberty/domain';
import type { ConnectorPort } from '@liberty/engine/ports';
import type { ConnectorContext, ConnectorDef, ExternalDelta } from '@liberty/module-sdk';
import type { QuarantinedSummarizer } from './summarizer';

/** Returns undefined (or '') when the secret is not configured; connectors then run in starter mode. */
export type SecretReader = (name: string, connector: ConnectorId) => string | undefined | Promise<string | undefined>;

export interface MirrorRunnerOptions {
  /** `engine.connector`. The runner holds a ConnectorPort and nothing else from the engine. */
  readonly openConnector: (def: ConnectorDef) => ConnectorPort;
  readonly connectors: readonly ConnectorDef[];
  readonly summarizer: QuarantinedSummarizer;
  readonly secrets: SecretReader;
  /** Per-connector user config, e.g. `{ spaces: { 'studio/vaultshop': spaceId } }`. */
  readonly configFor?: (id: ConnectorId) => unknown;
}

export interface SyncResult {
  readonly connector: ConnectorId;
  /** Deltas handed to `ingest`. */
  readonly ingested: number;
  readonly summarized: number;
  /** Cards still without a summary; `ingest` hands them back on the next run. */
  readonly pending: number;
  readonly cursor: string;
}
export type SyncEntry = ({ readonly ok: true } & SyncResult) | { readonly ok: false; readonly connector: ConnectorId; readonly error: string };
export interface SyncAllResult {
  readonly synced: number;
  readonly summarized: number;
  readonly results: readonly SyncEntry[];
}
export interface WebhookRequest {
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array;
}

export interface MirrorRunner {
  readonly connectors: readonly ConnectorId[];
  syncOne(id: ConnectorId, signal?: AbortSignal): Promise<SyncResult>;
  /** One failing connector becomes an error entry; the rest still run. */
  syncAll(signal?: AbortSignal): Promise<SyncAllResult>;
  handleWebhook(id: ConnectorId, request: WebhookRequest, signal?: AbortSignal): Promise<SyncResult>;
}

/** A connector may read only its own secrets: GITHUB_* for `github`, ZITEMAKER_* for `zitemaker`. */
const ownsSecret = (id: ConnectorId, name: string) => name.startsWith(`${id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_`);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function createMirrorRunner(options: MirrorRunnerOptions): MirrorRunner {
  const defs = new Map<ConnectorId, ConnectorDef>();
  for (const def of options.connectors) {
    if (defs.has(def.id)) throw new TypeError(`connector ${def.id} is registered twice`);
    defs.set(def.id, def);
  }
  const ports = new Map<ConnectorId, ConnectorPort>();
  /** One run at a time per connector, so a webhook and a poll never interleave cursor writes. */
  const queues = new Map<ConnectorId, Promise<unknown>>();

  function lookup(id: ConnectorId): { def: ConnectorDef; port: ConnectorPort } {
    const def = defs.get(id);
    if (!def) throw new Error(`unknown connector ${id}`);
    let port = ports.get(id);
    if (!port) {
      port = options.openConnector(def);
      ports.set(id, port);
    }
    return { def, port };
  }

  function serial<T>(id: ConnectorId, run: () => Promise<T>): Promise<T> {
    const next = (queues.get(id) ?? Promise.resolve()).then(run, run);
    queues.set(id, next.catch(() => undefined));
    return next;
  }

  function contextFor(def: ConnectorDef, signal: AbortSignal): ConnectorContext {
    return {
      config: options.configFor?.(def.id) ?? null,
      signal,
      secret: async (name) => {
        if (!ownsSecret(def.id, name)) throw new Error(`connector ${def.id} may not read secret ${name}`);
        return ((await options.secrets(name, def.id)) ?? '').trim();
      },
    };
  }

  /** Runs after `ingest` has committed: no transaction is open while the model reads. */
  async function summarizeAll(def: ConnectorDef, port: ConnectorPort, deltas: readonly ExternalDelta[], needSummary: ReadonlyMap<string, CardId>, signal: AbortSignal) {
    const byExternalId = new Map(deltas.map((d) => [d.externalId, d]));
    let summarized = 0;
    for (const [externalId, card] of needSummary) {
      signal.throwIfAborted();
      const delta = byExternalId.get(externalId);
      if (!delta) continue;
      try {
        const summary = await options.summarizer.summarize({ source: def.id, sender: delta.sender, subject: delta.subject, raw: delta.raw }, signal);
        await port.attachSummary(card, summary);
        summarized++;
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
    return { summarized, pending: needSummary.size - summarized };
  }

  async function commit(id: ConnectorId, port: ConnectorPort, def: ConnectorDef, deltas: readonly ExternalDelta[], cursor: string, signal: AbortSignal): Promise<SyncResult> {
    const needSummary = await port.ingest(deltas, cursor);
    const { summarized, pending } = await summarizeAll(def, port, deltas, needSummary, signal);
    return { connector: id, ingested: deltas.length, summarized, pending, cursor };
  }

  const syncOne = (id: ConnectorId, signal: AbortSignal = new AbortController().signal) =>
    serial(id, async () => {
      const { def, port } = lookup(id);
      signal.throwIfAborted();
      const before = await port.cursor();
      const { deltas, cursor } = await def.sync(contextFor(def, signal), before);
      signal.throwIfAborted();
      return commit(id, port, def, deltas, cursor, signal);
    });

  return {
    connectors: [...defs.keys()],
    syncOne,

    async syncAll(signal) {
      const ids = [...defs.keys()];
      const settled = await Promise.allSettled(ids.map((id) => syncOne(id, signal)));
      const results = settled.map((s, i): SyncEntry =>
        s.status === 'fulfilled' ? { ok: true, ...s.value } : { ok: false, connector: ids[i] as ConnectorId, error: message(s.reason) },
      );
      const ok = results.filter((r) => r.ok);
      return { synced: ok.length, summarized: ok.reduce((n, r) => n + r.summarized, 0), results };
    },

    handleWebhook: (id, request, signal = new AbortController().signal) =>
      serial(id, async () => {
        const { def, port } = lookup(id);
        if (!def.webhook) throw new Error(`connector ${id} has no webhook`);
        const deltas = await def.webhook(contextFor(def, signal), request);
        const cursor = (await port.cursor()) ?? '';
        if (deltas.length === 0) return { connector: id, ingested: 0, summarized: 0, pending: 0, cursor };
        return commit(id, port, def, deltas, cursor, signal);
      }),
  };
}
