import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';

/** Why a public read did not produce a page. Callers record the code and message instead of guessing. */
export type FetchErrorCode =
  | 'invalid_url'
  | 'blocked'
  | 'robots'
  | 'timeout'
  | 'aborted'
  | 'too_many_redirects'
  | 'unsupported_type'
  | 'http_status'
  | 'network';

export class FetchError extends Error {
  constructor(
    readonly code: FetchErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'FetchError';
  }
}

export interface FetchLimits {
  /** Whole-read deadline, redirects and robots.txt included. */
  readonly timeoutMs: number;
  /** Decoded bytes kept from a page. Anything beyond is dropped and flagged truncated. */
  readonly maxBytes: number;
  readonly maxRedirects: number;
}

export const DEFAULT_LIMITS: FetchLimits = { timeoutMs: 20_000, maxBytes: 1_000_000, maxRedirects: 4 };

export interface FetchedPage {
  readonly rendered?: boolean;
  readonly requestedUrl: string;
  readonly finalUrl: string;
  readonly status: number;
  readonly contentType: string;
  readonly body: string;
  readonly truncated: boolean;
  readonly redirects: readonly string[];
  /** When the response finished arriving, ISO 8601 UTC. */
  readonly observedAt: string;
}

export interface PageFetcher {
  fetchPage(url: string, signal: AbortSignal, reserveRender?: () => Promise<boolean>): Promise<FetchedPage>;
}

export interface Resolved {
  readonly address: string;
  readonly family: number;
}

export interface PublicFetcherOptions {
  readonly limits?: Partial<FetchLimits>;
  readonly now?: () => Date;
  readonly resolve?: (hostname: string) => Promise<readonly Resolved[]>;
  /** Replaceable only so tests can reach a fixture on loopback. Production keeps `isPublicAddress`. */
  readonly allowAddress?: (ip: string) => boolean;
  /** Test seam for a fixture on a random port. Production keeps the default-ports-only rule. */
  readonly allowAnyPort?: boolean;
  readonly userAgent?: string;
}

const BLOCKED = new BlockList();
const V4_BLOCKED: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];
const V6_BLOCKED: readonly (readonly [string, number])[] = [
  ['::', 96],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
];
for (const [net, prefix] of V4_BLOCKED) BLOCKED.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of V6_BLOCKED) BLOCKED.addSubnet(net, prefix, 'ipv6');

/** True only for a globally routable unicast address. Loopback, private, link-local, CGNAT, multicast, mapped and transition ranges are refused. */
export function isPublicAddress(ip: string): boolean {
  const bare = ip.replace(/^\[|\]$/g, '').split('%')[0] ?? '';
  const family = isIP(bare);
  if (family === 0) return false;
  if (family === 6 && isMappedV4(bare)) return false;
  return !BLOCKED.check(bare, family === 4 ? 'ipv4' : 'ipv6');
}

/** IPv4-mapped IPv6 (::ffff:a.b.c.d) is refused outright: the list cannot hold it, since it also matches every plain IPv4 address. */
function isMappedV4(ipv6: string): boolean {
  try {
    return new URL(`http://[${ipv6}]/`).hostname.startsWith('[::ffff:');
  } catch {
    return true;
  }
}

const INTERNAL_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.lan', '.home.arpa'];

function isInternalName(host: string): boolean {
  if (host === 'localhost') return true;
  if (!host.includes('.')) return true;
  return INTERNAL_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/** Parses an address the reader may fetch: http(s), default ports, no credentials, and no obviously internal host name. */
export function parsePublicUrl(raw: string, allowAddress: (ip: string) => boolean = isPublicAddress, anyPort = false): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchError('invalid_url', `Not a valid URL: ${raw.slice(0, 120)}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchError('invalid_url', `Only http and https pages can be read, not ${url.protocol}`);
  if (url.username || url.password) throw new FetchError('blocked', 'URLs with credentials are not read');
  if (url.port !== '' && !anyPort) throw new FetchError('blocked', 'Only the default web ports are read');
  assertPublicHost(url.hostname.toLowerCase().replace(/^\[|\]$/g, ''), allowAddress);
  return url;
}

function assertPublicHost(host: string, allowAddress: (ip: string) => boolean): void {
  if (isIP(host) === 0) {
    if (isInternalName(host)) throw new FetchError('blocked', 'Internal host names are never read');
    return;
  }
  if (!allowAddress(host)) throw new FetchError('blocked', 'Internal and private addresses are never read');
}

type LookupCallback = (err: Error | null, address: string | Resolved[], family?: number) => void;

/** Resolves once, checks every answer, and hands the checked addresses to the socket so a second lookup cannot rebind the name. */
function pinnedLookup(resolve: (host: string) => Promise<readonly Resolved[]>, allow: (ip: string) => boolean) {
  return (hostname: string, options: { all?: boolean }, callback: LookupCallback): void => {
    resolve(hostname).then(
      (answers) => {
        if (answers.length === 0 || !answers.every((a) => allow(a.address))) {
          callback(new FetchError('blocked', 'Host resolves to an internal or private address'), '');
          return;
        }
        if (options.all) callback(null, [...answers]);
        else callback(null, answers[0]!.address, answers[0]!.family);
      },
      (err: unknown) => callback(new FetchError('network', `DNS lookup failed: ${errText(err)}`), ''),
    );
  };
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface RawResponse {
  readonly status: number;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: Buffer;
  readonly truncated: boolean;
}

interface Ctx {
  readonly signal: AbortSignal;
  readonly userSignal: AbortSignal;
  readonly lookup: ReturnType<typeof pinnedLookup>;
  readonly userAgent: string;
  readonly allow: (ip: string) => boolean;
  readonly anyPort: boolean;
}

function decoderFor(encoding: string, res: Readable): Readable | null {
  if (encoding === '' || encoding === 'identity') return res;
  if (encoding === 'gzip' || encoding === 'x-gzip') return res.pipe(zlib.createGunzip());
  if (encoding === 'deflate') return res.pipe(zlib.createInflate());
  if (encoding === 'br') return res.pipe(zlib.createBrotliDecompress());
  return null;
}

async function collect(res: http.IncomingMessage, maxBytes: number): Promise<{ body: Buffer; truncated: boolean }> {
  const encoding = String(res.headers['content-encoding'] ?? '').trim().toLowerCase();
  const stream = decoderFor(encoding, res);
  if (!stream) {
    res.destroy();
    throw new FetchError('unsupported_type', `Unsupported content encoding: ${encoding}`);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const buf = chunk as Buffer;
    if (total + buf.length > maxBytes) {
      chunks.push(buf.subarray(0, maxBytes - total));
      res.destroy();
      stream.destroy();
      return { body: Buffer.concat(chunks), truncated: true };
    }
    chunks.push(buf);
    total += buf.length;
  }
  return { body: Buffer.concat(chunks), truncated: false };
}

function classify(err: unknown, ctx: Ctx): FetchError {
  if (err instanceof FetchError) return err;
  if (ctx.userSignal.aborted) return new FetchError('aborted', 'The research step was cancelled');
  if (ctx.signal.aborted) return new FetchError('timeout', 'The page did not finish loading before the deadline');
  return new FetchError('network', errText(err));
}

function requestOnce(url: URL, ctx: Ctx, maxBytes: number): Promise<RawResponse> {
  return new Promise<RawResponse>((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      {
        method: 'GET',
        agent: false,
        signal: ctx.signal,
        lookup: ctx.lookup as never,
        headers: {
          'user-agent': ctx.userAgent,
          accept: 'text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.1',
          'accept-encoding': 'gzip, deflate, br',
          'accept-language': 'en',
        },
      },
      (res) => {
        collect(res, maxBytes).then(
          (read) => resolve({ status: res.statusCode ?? 0, headers: res.headers, ...read }),
          (err: unknown) => reject(classify(err, ctx)),
        );
      },
    );
    req.on('error', (err) => reject(classify(err, ctx)));
    req.end();
  });
}

interface Followed {
  readonly raw: RawResponse;
  readonly finalUrl: URL;
  readonly redirects: string[];
}

function nextHop(raw: RawResponse, from: URL, ctx: Ctx): URL {
  const location = raw.headers.location;
  if (!location) throw new FetchError('http_status', `Redirect ${raw.status} without a Location header`);
  return parsePublicUrl(new URL(location, from).href, ctx.allow, ctx.anyPort);
}

async function follow(start: URL, ctx: Ctx, limits: FetchLimits, maxBytes: number, onHop?: (url: URL) => Promise<void>): Promise<Followed> {
  const redirects: string[] = [];
  let current = start;
  for (let hop = 0; hop <= limits.maxRedirects; hop += 1) {
    await onHop?.(current);
    const raw = await requestOnce(current, ctx, maxBytes);
    if (raw.status < 300 || raw.status >= 400 || raw.status === 304) return { raw, finalUrl: current, redirects };
    current = nextHop(raw, current, ctx);
    redirects.push(current.href);
  }
  throw new FetchError('too_many_redirects', `More than ${limits.maxRedirects} redirects`);
}

const ROBOTS_BYTES = 65_536;
const AGENT_TOKEN = 'liberresearch';

interface RobotsRule {
  readonly allow: boolean;
  readonly pattern: RegExp;
  readonly length: number;
}

function ruleRegex(path: string): RegExp {
  const escaped = path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped.endsWith('\\$') ? `${escaped.slice(0, -2)}$` : escaped}`);
}

function splitGroups(text: string): { agents: string[]; rules: RobotsRule[] }[] {
  const groups: { agents: string[]; rules: RobotsRule[] }[] = [];
  let open = false;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(line);
    if (!m) continue;
    const field = m[1]!.toLowerCase();
    const value = m[2] ?? '';
    if (field === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [] });
      groups[groups.length - 1]!.agents.push(value.toLowerCase());
      open = true;
    } else if ((field === 'allow' || field === 'disallow') && groups.length > 0) {
      open = false;
      if (value !== '') groups[groups.length - 1]!.rules.push({ allow: field === 'allow', pattern: ruleRegex(value), length: value.length });
    }
  }
  return groups;
}

/** RFC 9309 matching: the most specific agent group applies, the longest matching rule wins, and Allow wins a tie. */
export function robotsAllows(text: string, pathAndQuery: string): boolean {
  const groups = splitGroups(text);
  const named = groups.filter((g) => g.agents.some((a) => a !== '*' && a !== '' && AGENT_TOKEN.includes(a)));
  const chosen = named.length > 0 ? named : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules).filter((r) => r.pattern.test(pathAndQuery));
  const best = rules.reduce<RobotsRule | null>((top, r) => (!top || r.length > top.length || (r.length === top.length && r.allow) ? r : top), null);
  return best ? best.allow : true;
}

function decodeBody(body: Buffer, contentType: string): string {
  const header = /charset=["']?([\w-]+)/i.exec(contentType)?.[1];
  const meta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(body.subarray(0, 4096).toString('latin1'))?.[1];
  const label = header ?? meta ?? 'utf-8';
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}

const TEXT_TYPES = /^(text\/html|application\/xhtml\+xml|text\/plain)\b/i;

/** The only network path research uses to read arbitrary public pages. Bounded in time, size, redirects and destinations. */
export function createPublicFetcher(options: PublicFetcherOptions = {}): PageFetcher {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const now = options.now ?? (() => new Date());
  const allow = options.allowAddress ?? isPublicAddress;
  const anyPort = options.allowAnyPort ?? false;
  const resolve = options.resolve ?? ((host: string) => dns.promises.lookup(host, { all: true, verbatim: true }));
  const userAgent = options.userAgent ?? 'Mozilla/5.0 (compatible; LiberResearch/1.0; public-page-reader)';
  const lookup = pinnedLookup(resolve, allow);

  async function checkRobots(url: URL, ctx: Ctx): Promise<void> {
    const robotsUrl = new URL('/robots.txt', url);
    let result: Followed;
    try {
      result = await follow(robotsUrl, ctx, limits, ROBOTS_BYTES);
    } catch (err) {
      const failure = classify(err, ctx);
      if (failure.code === 'aborted' || failure.code === 'timeout') throw failure;
      throw new FetchError('robots', `robots.txt could not be checked: ${failure.message}`);
    }
    const { status, body } = result.raw;
    if (status >= 500) throw new FetchError('robots', `robots.txt is unavailable (HTTP ${String(status)})`);
    if (status >= 400) return;
    if (!robotsAllows(body.toString('utf8'), url.pathname + url.search)) {
      throw new FetchError('robots', 'The site’s robots.txt asks automated readers not to fetch this page');
    }
  }

  return {
    async fetchPage(raw: string, userSignal: AbortSignal): Promise<FetchedPage> {
      const start = parsePublicUrl(raw, allow, anyPort);
      const signal = AbortSignal.any([userSignal, AbortSignal.timeout(limits.timeoutMs)]);
      const ctx: Ctx = { signal, userSignal, lookup, userAgent, allow, anyPort };
      const { raw: res, finalUrl, redirects } = await follow(start, ctx, limits, limits.maxBytes, (hop) => checkRobots(hop, ctx));
      const contentType = String(res.headers['content-type'] ?? '');
      if (res.status >= 400 || res.status < 200) throw new FetchError('http_status', `The site answered HTTP ${String(res.status)}`);
      if (contentType !== '' && !TEXT_TYPES.test(contentType)) throw new FetchError('unsupported_type', `Not a text page (${contentType.split(';')[0]})`);
      return {
        requestedUrl: raw,
        finalUrl: finalUrl.href,
        status: res.status,
        contentType,
        body: decodeBody(res.body, contentType),
        truncated: res.truncated,
        redirects,
        observedAt: now().toISOString(),
      };
    },
  };
}
