import { DISCORD_KEYS } from './discord';
import { listOf, secretOf } from './effect-kit';
import { GITHUB_KEYS } from './github';
import { GMAIL_KEYS } from './gmail';
import { checkEndpoint, DEFAULT_LIMITS, isRecord, parseJson, scrub, sendHttp, statusFailure, type HttpLimits } from './http';
import { MCP_KEYS } from './mcp-adapter';
import { createMcpClient, type McpClient, type McpToolAnnotations } from './mcp-client';
import { IntegrationError, type FetchLike, type IntegrationSettings } from './types';
import type { ZitemakerReadName, ZitemakerReads } from './zitemaker';

const GMAIL_DEFAULT_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GCAL_DEFAULT_BASE = 'https://www.googleapis.com/calendar/v3';
const GITHUB_DEFAULT_BASE = 'https://api.github.com';
const DISCORD_DEFAULT_BASE = 'https://discord.com/api/v10';

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SNOWFLAKE_RE = /^\d{15,25}$/;
const GMAIL_ID_RE = /^[A-Za-z0-9_-]{4,120}$/;
const MAX_MESSAGE_BODY_CHARS = 6_000;
const MAX_FREE_SLOT_WINDOW_MS = 14 * 24 * 60 * 60_000;
const MAX_MCP_ARG_CHARS = 20_000;

export interface ConnectorReadStatus {
  readonly provider: 'gmail' | 'gcal' | 'github' | 'discord' | 'zitemaker' | 'mcp';
  readonly configured: boolean;
  readonly details: string;
}

export interface GmailSearchSummary {
  readonly id: string;
  readonly threadId: string;
  readonly subject: string;
  readonly from: string;
  readonly to: string;
  readonly date: string;
  readonly snippet: string;
}

export interface GmailThreadMessage {
  readonly id: string;
  readonly subject: string;
  readonly from: string;
  readonly to: string;
  readonly date: string;
  readonly body: string;
}

export interface GcalEventSummary {
  readonly id: string;
  readonly status: string;
  readonly summary: string;
  readonly start: string;
  readonly end: string;
  readonly allDay: boolean;
  readonly location: string | null;
  readonly organizer: string | null;
  readonly attendeesCount: number;
  readonly htmlLink: string | null;
}

export interface GcalFreeSlot {
  readonly start: string;
  readonly end: string;
  readonly minutes: number;
}

export interface GithubIssueSummary {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly author: string;
  readonly labels: readonly string[];
  readonly updatedAt: string;
  readonly commentsCount: number;
  readonly url: string;
}

export interface DiscordChannelSummary {
  readonly id: string;
  readonly name: string | null;
  readonly type: number | null;
}

export interface DiscordMessageSummary {
  readonly id: string;
  readonly author: string;
  readonly timestamp: string;
  readonly content: string;
}

export interface McpToolSummary {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations?: McpToolAnnotations;
  readonly allowedForRead: boolean;
}

export interface ConnectorReaders {
  status(): readonly ConnectorReadStatus[];
  gmail: {
    search(input: { readonly query: string; readonly maxResults?: number }, signal: AbortSignal): Promise<{
      readonly count: number;
      readonly messages: readonly GmailSearchSummary[];
    }>;
    readThread(input: { readonly threadId: string }, signal: AbortSignal): Promise<{
      readonly threadId: string;
      readonly messages: readonly GmailThreadMessage[];
      readonly fullText: string;
    }>;
  };
  gcal: {
    listEvents(
      input: {
        readonly timeMin?: string;
        readonly timeMax?: string;
        readonly calendarId?: string;
        readonly query?: string;
        readonly maxResults?: number;
      },
      signal: AbortSignal,
    ): Promise<{
      readonly calendarId: string;
      readonly timeMin: string;
      readonly timeMax: string;
      readonly events: readonly GcalEventSummary[];
    }>;
    freeSlots(
      input: {
        readonly timeMin?: string;
        readonly timeMax?: string;
        readonly minMinutes?: number;
        readonly calendarId?: string;
      },
      signal: AbortSignal,
    ): Promise<{
      readonly calendarId: string;
      readonly timeMin: string;
      readonly timeMax: string;
      readonly minMinutes: number;
      readonly freeSlots: readonly GcalFreeSlot[];
    }>;
  };
  github: {
    listIssues(
      input: { readonly repo: string; readonly state?: 'open' | 'closed' | 'all'; readonly limit?: number },
      signal: AbortSignal,
    ): Promise<{ readonly repo: string; readonly issues: readonly GithubIssueSummary[] }>;
    listPrs(
      input: { readonly repo: string; readonly state?: 'open' | 'closed' | 'all'; readonly limit?: number },
      signal: AbortSignal,
    ): Promise<{ readonly repo: string; readonly prs: readonly GithubIssueSummary[] }>;
    readItem(
      input: { readonly repo: string; readonly number: number },
      signal: AbortSignal,
    ): Promise<{
      readonly repo: string;
      readonly number: number;
      readonly isPullRequest: boolean;
      readonly title: string;
      readonly state: string;
      readonly author: string;
      readonly labels: readonly string[];
      readonly body: string;
      readonly url: string;
      readonly comments: readonly { readonly author: string; readonly createdAt: string; readonly body: string }[];
      readonly fullText: string;
    }>;
  };
  discord: {
    listChannels(signal: AbortSignal): Promise<{ readonly channels: readonly DiscordChannelSummary[] }>;
    readMessages(
      input: { readonly channelId: string; readonly limit?: number },
      signal: AbortSignal,
    ): Promise<{
      readonly channelId: string;
      readonly messages: readonly DiscordMessageSummary[];
      readonly fullText: string;
    }>;
  };
  zitemaker: {
    read<N extends ZitemakerReadName>(
      name: N,
      args: ZitemakerReads[N]['args'],
      signal: AbortSignal,
    ): Promise<ZitemakerReads[N]['result']>;
  };
  mcp: {
    listTools(signal: AbortSignal): Promise<{ readonly tools: readonly McpToolSummary[] }>;
    callRead(
      input: { readonly tool: string; readonly args?: Readonly<Record<string, unknown>> },
      signal: AbortSignal,
    ): Promise<{ readonly tool: string; readonly isError: boolean; readonly value: unknown; readonly text: string }>;
  };
}

export interface ConnectorReadersOptions {
  readonly settings: IntegrationSettings;
  readonly integrations: {
    read<N extends ZitemakerReadName>(name: N, args: ZitemakerReads[N]['args'], signal: AbortSignal): Promise<ZitemakerReads[N]['result']>;
  };
  readonly fetch?: FetchLike | undefined;
  readonly limits?: HttpLimits | undefined;
  readonly ensureFreshToken?: ((provider: 'gmail' | 'gcal', signal: AbortSignal) => Promise<void>) | undefined;
  readonly endpoints?: {
    readonly gmail?: string | undefined;
    readonly gcal?: string | undefined;
    readonly github?: string | undefined;
    readonly discord?: string | undefined;
  } | undefined;
  readonly now?: (() => Date) | undefined;
}

function clampInt(raw: number | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) throw new IntegrationError('invalid_input', 'Numeric parameter must be finite.');
  return Math.min(max, Math.max(min, Math.trunc(raw)));
}

function headerMap(payload: unknown): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!isRecord(payload) || !Array.isArray(payload['headers'])) return out;
  for (const h of payload['headers']) {
    if (!isRecord(h) || typeof h['name'] !== 'string' || typeof h['value'] !== 'string') continue;
    const key = h['name'].toLowerCase();
    if (!(key in out)) out[key] = h['value'];
  }
  return out;
}

function decodeBase64Url(encoded: string): string {
  try {
    return Buffer.from(encoded, 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractGmailBody(payload: unknown): string {
  const plain: string[] = [];
  const html: string[] = [];
  const visit = (part: unknown): void => {
    if (!isRecord(part)) return;
    const mime = typeof part['mimeType'] === 'string' ? part['mimeType'].toLowerCase() : '';
    const bodyData = isRecord(part['body']) && typeof part['body']['data'] === 'string' ? part['body']['data'] : '';
    if (bodyData) {
      if (mime === 'text/plain') plain.push(decodeBase64Url(bodyData));
      else if (mime === 'text/html') html.push(stripHtmlTags(decodeBase64Url(bodyData)));
    }
    if (Array.isArray(part['parts'])) {
      for (const child of part['parts']) visit(child);
    }
  };
  visit(payload);
  const combined = (plain.length > 0 ? plain : html).join('\n\n').replace(/\r\n/g, '\n').trim();
  return combined.length > MAX_MESSAGE_BODY_CHARS ? `${combined.slice(0, MAX_MESSAGE_BODY_CHARS - 1)}…` : combined;
}

function clipText(raw: string, max: number): string {
  const cleaned = raw.trim();
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

function parseRepo(raw: string): string {
  const clean = raw.trim();
  if (!REPO_RE.test(clean)) throw new IntegrationError('invalid_input', '"repo" must look like owner/name.');
  return clean;
}

function parseGithubState(raw: string | undefined): 'open' | 'closed' | 'all' {
  if (raw === undefined) return 'open';
  if (raw === 'open' || raw === 'closed' || raw === 'all') return raw;
  throw new IntegrationError('invalid_input', '"state" must be open, closed, or all.');
}

function parseGithubSummary(row: Readonly<Record<string, unknown>>): GithubIssueSummary {
  const user = isRecord(row['user']) && typeof row['user']['login'] === 'string' ? row['user']['login'] : 'unknown';
  const labels = Array.isArray(row['labels'])
    ? row['labels']
        .map((l) => (isRecord(l) && typeof l['name'] === 'string' ? l['name'] : typeof l === 'string' ? l : ''))
        .filter(Boolean)
    : [];
  return {
    number: typeof row['number'] === 'number' ? row['number'] : 0,
    title: typeof row['title'] === 'string' ? row['title'] : '',
    state: typeof row['state'] === 'string' ? row['state'] : 'open',
    author: user,
    labels,
    updatedAt: typeof row['updated_at'] === 'string' ? row['updated_at'] : '',
    commentsCount: typeof row['comments'] === 'number' ? row['comments'] : 0,
    url: typeof row['html_url'] === 'string' ? row['html_url'] : '',
  };
}

function decisionToolNamesFromSettings(settings: IntegrationSettings): ReadonlySet<string> {
  const raw = secretOf(settings, 'MCP_DECISION_TOOLS');
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    const names = new Set<string>();
    for (const item of parsed) {
      if (typeof item === 'string' && item.trim()) {
        names.add(item.trim());
      } else if (isRecord(item)) {
        for (const key of ['tool', 'name', 'operation']) {
          const val = item[key];
          if (typeof val === 'string' && val.trim()) names.add(val.trim());
        }
      }
    }
    return names;
  } catch {
    return new Set();
  }
}

export function createConnectorReaders(options: ConnectorReadersOptions): ConnectorReaders {
  const fetchImpl = options.fetch ?? fetch;
  const limits = options.limits ?? DEFAULT_LIMITS;
  const now = options.now ?? (() => new Date());

  const gmailBase = options.endpoints?.gmail ?? GMAIL_DEFAULT_BASE;
  const gcalBase = options.endpoints?.gcal ?? GCAL_DEFAULT_BASE;
  const githubBase = options.endpoints?.github ?? GITHUB_DEFAULT_BASE;
  const discordBase = options.endpoints?.discord ?? DISCORD_DEFAULT_BASE;

  let cachedMcp: { readonly fingerprint: string; readonly client: McpClient } | null = null;

  const getJson = async (
    url: string,
    headers: Readonly<Record<string, string>>,
    secrets: readonly string[],
    providerLabel: string,
    signal: AbortSignal,
  ): Promise<unknown> => {
    const host = new URL(url).host;
    const response = await sendHttp(fetchImpl, { url, method: 'GET', headers }, signal, limits);
    if (response.status < 200 || response.status >= 300) {
      throw statusFailure(response.status, host, secrets, response.text);
    }
    return parseJson(response.text, providerLabel);
  };

  const gmailHeaders = async (signal: AbortSignal): Promise<{ readonly token: string; readonly headers: Readonly<Record<string, string>> }> => {
    await options.ensureFreshToken?.('gmail', signal);
    const token = secretOf(options.settings, GMAIL_KEYS.token);
    if (token === '') throw new IntegrationError('not_configured', 'Connect Gmail in Settings > Connectors first.');
    return { token, headers: { authorization: `Bearer ${token}`, accept: 'application/json' } };
  };

  const gcalHeaders = async (signal: AbortSignal): Promise<{ readonly token: string; readonly headers: Readonly<Record<string, string>> }> => {
    await options.ensureFreshToken?.('gcal', signal);
    const token = secretOf(options.settings, 'GCAL_ACCESS_TOKEN');
    if (token === '') throw new IntegrationError('not_configured', 'Connect Google Calendar in Settings > Connectors first.');
    return { token, headers: { authorization: `Bearer ${token}`, accept: 'application/json' } };
  };

  const githubHeaders = (): { readonly token: string; readonly headers: Readonly<Record<string, string>> } => {
    const token = secretOf(options.settings, GITHUB_KEYS.token);
    if (token === '') throw new IntegrationError('not_configured', 'Add the GitHub token in Settings > Connectors.');
    return {
      token,
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'liberty',
      },
    };
  };

  const discordHeaders = (): { readonly token: string; readonly headers: Readonly<Record<string, string>> } => {
    const token = secretOf(options.settings, DISCORD_KEYS.token);
    if (token === '') throw new IntegrationError('not_configured', 'Add the Discord bot token in Settings > Connectors.');
    return {
      token,
      headers: {
        authorization: `Bot ${token}`,
        accept: 'application/json',
        'user-agent': 'DiscordBot (liberty, 1)',
      },
    };
  };

  const mcpClient = (): McpClient => {
    const rawUrl = secretOf(options.settings, MCP_KEYS.url);
    if (rawUrl === '') throw new IntegrationError('not_configured', 'Add the MCP server URL in Settings > Connectors.');
    const token = secretOf(options.settings, MCP_KEYS.token);
    const fingerprint = `${rawUrl}|${token}`;
    if (cachedMcp?.fingerprint !== fingerprint) {
      cachedMcp = {
        fingerprint,
        client: createMcpClient({
          url: checkEndpoint(rawUrl, 'The MCP server URL'),
          token,
          fetch: fetchImpl,
          limits,
        }),
      };
    }
    return cachedMcp.client;
  };

  const fetchGcalEvents = async (
    input: {
      readonly timeMin?: string;
      readonly timeMax?: string;
      readonly calendarId?: string;
      readonly query?: string;
      readonly maxResults: number;
    },
    signal: AbortSignal,
  ) => {
    const { token, headers } = await gcalHeaders(signal);
    const calendarId = (input.calendarId ?? 'primary').trim() || 'primary';
    if (calendarId.length > 200) throw new IntegrationError('invalid_input', '"calendarId" is too long.');

    const baseDate = now();
    const startIso = input.timeMin ? input.timeMin.trim() : baseDate.toISOString();
    const startMs = Date.parse(startIso);
    if (!Number.isFinite(startMs)) throw new IntegrationError('invalid_input', '"timeMin" must be a valid ISO-8601 date.');

    const endIso = input.timeMax ? input.timeMax.trim() : new Date(startMs + 7 * 24 * 60 * 60_000).toISOString();
    const endMs = Date.parse(endIso);
    if (!Number.isFinite(endMs) || endMs <= startMs) {
      throw new IntegrationError('invalid_input', '"timeMax" must be a valid ISO-8601 date after timeMin.');
    }

    const params = new URLSearchParams({
      singleEvents: 'true',
      orderBy: 'startTime',
      timeMin: new Date(startMs).toISOString(),
      timeMax: new Date(endMs).toISOString(),
      maxResults: String(input.maxResults),
    });
    if (input.query?.trim()) params.set('q', input.query.trim());

    const json = await getJson(
      `${gcalBase}/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`,
      headers,
      [token],
      'Google Calendar',
      signal,
    );
    if (!isRecord(json)) throw new IntegrationError('invalid_response', 'Google Calendar returned an unexpected response.');
    const rawItems = Array.isArray(json['items']) ? json['items'] : [];
    const events: GcalEventSummary[] = rawItems.flatMap((row): GcalEventSummary[] => {
      if (!isRecord(row) || typeof row['id'] !== 'string') return [];
      const startObj = isRecord(row['start']) ? row['start'] : {};
      const endObj = isRecord(row['end']) ? row['end'] : {};
      const allDay = typeof startObj['date'] === 'string' && startObj['dateTime'] === undefined;
      const start =
        typeof startObj['dateTime'] === 'string'
          ? startObj['dateTime']
          : typeof startObj['date'] === 'string'
            ? startObj['date']
            : '';
      const end =
        typeof endObj['dateTime'] === 'string'
          ? endObj['dateTime']
          : typeof endObj['date'] === 'string'
            ? endObj['date']
            : start;
      const org = isRecord(row['organizer'])
        ? typeof row['organizer']['displayName'] === 'string'
          ? row['organizer']['displayName']
          : typeof row['organizer']['email'] === 'string'
            ? row['organizer']['email']
            : null
        : null;
      const attendees = Array.isArray(row['attendees']) ? row['attendees'].length : 0;
      return [
        {
          id: row['id'],
          status: typeof row['status'] === 'string' ? row['status'] : 'confirmed',
          summary: typeof row['summary'] === 'string' && row['summary'].trim() ? row['summary'] : 'Untitled event',
          start,
          end,
          allDay,
          location: typeof row['location'] === 'string' && row['location'].trim() ? row['location'] : null,
          organizer: org,
          attendeesCount: attendees,
          htmlLink: typeof row['htmlLink'] === 'string' ? row['htmlLink'] : null,
        },
      ];
    });

    return {
      calendarId,
      timeMin: new Date(startMs).toISOString(),
      timeMax: new Date(endMs).toISOString(),
      events,
    };
  };

  return {
    status(): readonly ConnectorReadStatus[] {
      const gmailAccount = secretOf(options.settings, 'GMAIL_ACCOUNT');
      const gcalAccount = secretOf(options.settings, 'GCAL_ACCOUNT');
      const githubAccount = secretOf(options.settings, 'GITHUB_ACCOUNT');
      const discordChannels = listOf(options.settings, 'DISCORD_CHANNEL_IDS');
      const zitemakerUrl = secretOf(options.settings, 'ZITEMAKER_MCP_URL');
      const mcpUrl = secretOf(options.settings, MCP_KEYS.url);

      return [
        {
          provider: 'gmail',
          configured:
            secretOf(options.settings, GMAIL_KEYS.token) !== '' ||
            secretOf(options.settings, 'GMAIL_REFRESH_TOKEN') !== '',
          details: gmailAccount ? `connected (${gmailAccount})` : 'not connected',
        },
        {
          provider: 'gcal',
          configured:
            secretOf(options.settings, 'GCAL_ACCESS_TOKEN') !== '' ||
            secretOf(options.settings, 'GCAL_REFRESH_TOKEN') !== '',
          details: gcalAccount ? `connected (${gcalAccount})` : 'not connected',
        },
        {
          provider: 'github',
          configured: secretOf(options.settings, GITHUB_KEYS.token) !== '',
          details: githubAccount ? `connected (${githubAccount})` : secretOf(options.settings, GITHUB_KEYS.token) !== '' ? 'configured' : 'not connected',
        },
        {
          provider: 'discord',
          configured: secretOf(options.settings, DISCORD_KEYS.token) !== '',
          details:
            secretOf(options.settings, DISCORD_KEYS.token) !== ''
              ? `configured (${String(discordChannels.length)} channels)`
              : 'not connected',
        },
        {
          provider: 'zitemaker',
          configured:
            zitemakerUrl !== '' && secretOf(options.settings, 'ZITEMAKER_AGENT_KEY') !== '',
          details: zitemakerUrl !== '' ? 'configured' : 'not connected',
        },
        {
          provider: 'mcp',
          configured: mcpUrl !== '',
          details: mcpUrl !== '' ? `configured (${mcpUrl})` : 'not connected',
        },
      ];
    },

    gmail: {
      async search(input, signal) {
        const query = input.query.trim();
        if (!query) throw new IntegrationError('invalid_input', '"query" must be non-empty.');
        const maxResults = clampInt(input.maxResults, 10, 1, 20);
        const { token, headers } = await gmailHeaders(signal);

        const listJson = await getJson(
          `${gmailBase}/messages?q=${encodeURIComponent(query)}&maxResults=${String(maxResults)}`,
          headers,
          [token],
          'Gmail',
          signal,
        );
        if (!isRecord(listJson)) throw new IntegrationError('invalid_response', 'Gmail returned an unexpected listing.');
        const rows = Array.isArray(listJson['messages']) ? listJson['messages'] : [];
        const ids = rows
          .flatMap((r) => (isRecord(r) && typeof r['id'] === 'string' && GMAIL_ID_RE.test(r['id']) ? [r['id']] : []))
          .slice(0, maxResults);

        const messages: GmailSearchSummary[] = [];
        for (let i = 0; i < ids.length; i += 5) {
          const batch = ids.slice(i, i + 5);
          const fetched = await Promise.all(
            batch.map(async (id): Promise<GmailSearchSummary | null> => {
              const msg = await getJson(
                `${gmailBase}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`,
                headers,
                [token],
                'Gmail',
                signal,
              );
              if (!isRecord(msg)) return null;
              const hdrs = headerMap(msg['payload']);
              return {
                id,
                threadId: typeof msg['threadId'] === 'string' ? msg['threadId'] : id,
                subject: hdrs['subject'] ?? '(no subject)',
                from: hdrs['from'] ?? '',
                to: hdrs['to'] ?? '',
                date: hdrs['date'] ?? '',
                snippet: typeof msg['snippet'] === 'string' ? msg['snippet'] : '',
              };
            }),
          );
          for (const item of fetched) {
            if (item) messages.push(item);
          }
        }

        return { count: messages.length, messages };
      },

      async readThread(input, signal) {
        const threadId = input.threadId.trim();
        if (!GMAIL_ID_RE.test(threadId)) throw new IntegrationError('invalid_input', '"threadId" is invalid.');
        const { token, headers } = await gmailHeaders(signal);
        const threadJson = await getJson(
          `${gmailBase}/threads/${encodeURIComponent(threadId)}?format=full`,
          headers,
          [token],
          'Gmail',
          signal,
        );
        if (!isRecord(threadJson) || !Array.isArray(threadJson['messages'])) {
          throw new IntegrationError('invalid_response', 'Gmail returned an unexpected thread body.');
        }

        const messages: GmailThreadMessage[] = threadJson['messages'].flatMap((m): GmailThreadMessage[] => {
          if (!isRecord(m)) return [];
          const hdrs = headerMap(m['payload']);
          const body = extractGmailBody(m['payload']) || (typeof m['snippet'] === 'string' ? m['snippet'] : '');
          return [
            {
              id: typeof m['id'] === 'string' ? m['id'] : '',
              subject: hdrs['subject'] ?? '(no subject)',
              from: hdrs['from'] ?? '',
              to: hdrs['to'] ?? '',
              date: hdrs['date'] ?? '',
              body,
            },
          ];
        });

        const fullText = messages
          .map((m) => `From: ${m.from}\nTo: ${m.to}\nDate: ${m.date}\nSubject: ${m.subject}\n\n${m.body}`)
          .join('\n\n---\n\n');

        return { threadId, messages, fullText };
      },
    },

    gcal: {
      async listEvents(input, signal) {
        const maxResults = clampInt(input.maxResults, 25, 1, 50);
        return fetchGcalEvents({ ...input, maxResults }, signal);
      },

      async freeSlots(input, signal) {
        const minMinutes = clampInt(input.minMinutes, 30, 5, 720);
        const baseDate = now();
        const startIso = input.timeMin ? input.timeMin.trim() : baseDate.toISOString();
        const startMs = Date.parse(startIso);
        if (!Number.isFinite(startMs)) throw new IntegrationError('invalid_input', '"timeMin" must be a valid ISO-8601 date.');
        const rawEndMs = input.timeMax ? Date.parse(input.timeMax.trim()) : startMs + 7 * 24 * 60 * 60_000;
        if (!Number.isFinite(rawEndMs) || rawEndMs <= startMs) {
          throw new IntegrationError('invalid_input', '"timeMax" must be a valid ISO-8601 date after timeMin.');
        }
        const cappedEndMs = Math.min(rawEndMs, startMs + MAX_FREE_SLOT_WINDOW_MS);

        const listed = await fetchGcalEvents(
          {
            timeMin: new Date(startMs).toISOString(),
            timeMax: new Date(cappedEndMs).toISOString(),
            ...(input.calendarId ? { calendarId: input.calendarId } : {}),
            maxResults: 100,
          },
          signal,
        );

        const busy = listed.events
          .filter((e) => e.status !== 'cancelled' && !e.allDay)
          .map((e) => ({ start: Date.parse(e.start), end: Date.parse(e.end) }))
          .filter((span) => Number.isFinite(span.start) && Number.isFinite(span.end) && span.end > startMs && span.start < cappedEndMs)
          .map((span) => ({
            start: Math.max(startMs, span.start),
            end: Math.min(cappedEndMs, span.end),
          }))
          .toSorted((a, b) => a.start - b.start);

        const merged: Array<{ start: number; end: number }> = [];
        for (const span of busy) {
          const prev = merged.at(-1);
          if (!prev || span.start > prev.end) {
            merged.push({ ...span });
          } else if (span.end > prev.end) {
            prev.end = span.end;
          }
        }

        const freeSlots: GcalFreeSlot[] = [];
        let cursor = startMs;
        for (const span of merged) {
          if (span.start > cursor) {
            const minutes = Math.floor((span.start - cursor) / 60_000);
            if (minutes >= minMinutes) {
              freeSlots.push({
                start: new Date(cursor).toISOString(),
                end: new Date(span.start).toISOString(),
                minutes,
              });
            }
          }
          if (span.end > cursor) cursor = span.end;
        }
        if (cappedEndMs > cursor) {
          const minutes = Math.floor((cappedEndMs - cursor) / 60_000);
          if (minutes >= minMinutes) {
            freeSlots.push({
              start: new Date(cursor).toISOString(),
              end: new Date(cappedEndMs).toISOString(),
              minutes,
            });
          }
        }

        return {
          calendarId: listed.calendarId,
          timeMin: listed.timeMin,
          timeMax: listed.timeMax,
          minMinutes,
          freeSlots,
        };
      },
    },

    github: {
      async listIssues(input, signal) {
        const repo = parseRepo(input.repo);
        const state = parseGithubState(input.state);
        const limit = clampInt(input.limit, 20, 1, 50);
        const { token, headers } = githubHeaders();

        const rows = await getJson(
          `${githubBase}/repos/${repo}/issues?state=${state}&per_page=${String(limit)}&sort=updated&direction=desc`,
          headers,
          [token],
          'GitHub',
          signal,
        );
        if (!Array.isArray(rows)) throw new IntegrationError('invalid_response', 'GitHub returned an unexpected issues list.');
        const issues = rows
          .filter((r): r is Readonly<Record<string, unknown>> => isRecord(r) && !Object.hasOwn(r, 'pull_request'))
          .map(parseGithubSummary);
        return { repo, issues };
      },

      async listPrs(input, signal) {
        const repo = parseRepo(input.repo);
        const state = parseGithubState(input.state);
        const limit = clampInt(input.limit, 20, 1, 50);
        const { token, headers } = githubHeaders();

        const rows = await getJson(
          `${githubBase}/repos/${repo}/pulls?state=${state}&per_page=${String(limit)}&sort=updated&direction=desc`,
          headers,
          [token],
          'GitHub',
          signal,
        );
        if (!Array.isArray(rows)) throw new IntegrationError('invalid_response', 'GitHub returned an unexpected pull requests list.');
        const prs = rows.filter(isRecord).map(parseGithubSummary);
        return { repo, prs };
      },

      async readItem(input, signal) {
        const repo = parseRepo(input.repo);
        const num = input.number;
        if (typeof num !== 'number' || !Number.isInteger(num) || num < 1) {
          throw new IntegrationError('invalid_input', '"number" must be a positive integer.');
        }
        const { token, headers } = githubHeaders();
        const [itemRaw, commentsRaw] = await Promise.all([
          getJson(`${githubBase}/repos/${repo}/issues/${String(num)}`, headers, [token], 'GitHub', signal),
          getJson(`${githubBase}/repos/${repo}/issues/${String(num)}/comments?per_page=20`, headers, [token], 'GitHub', signal),
        ]);
        if (!isRecord(itemRaw)) throw new IntegrationError('invalid_response', 'GitHub returned an unexpected item.');
        const summary = parseGithubSummary(itemRaw);
        const isPullRequest = Object.hasOwn(itemRaw, 'pull_request');
        const body = clipText(typeof itemRaw['body'] === 'string' ? itemRaw['body'] : '', MAX_MESSAGE_BODY_CHARS);
        const comments = (Array.isArray(commentsRaw) ? commentsRaw : []).flatMap((c) => {
          if (!isRecord(c)) return [];
          const author = isRecord(c['user']) && typeof c['user']['login'] === 'string' ? c['user']['login'] : 'unknown';
          return [
            {
              author,
              createdAt: typeof c['created_at'] === 'string' ? c['created_at'] : '',
              body: clipText(typeof c['body'] === 'string' ? c['body'] : '', 2_000),
            },
          ];
        });
        const fullText = [
          `${isPullRequest ? 'PR' : 'Issue'} #${String(num)}: ${summary.title} [${summary.state}] by @${summary.author}`,
          body || '(empty description)',
          ...comments.map((c) => `Comment by @${c.author} (${c.createdAt}):\n${c.body}`),
        ].join('\n\n');

        return {
          repo,
          number: num,
          isPullRequest,
          title: summary.title,
          state: summary.state,
          author: summary.author,
          labels: summary.labels,
          body,
          url: summary.url,
          comments,
          fullText,
        };
      },
    },

    discord: {
      async listChannels(signal) {
        const { token, headers } = discordHeaders();
        const configuredIds = [...new Set([...listOf(options.settings, 'DISCORD_CHANNEL_IDS'), ...listOf(options.settings, DISCORD_KEYS.channels)])];
        const validIds = configuredIds.filter((id) => SNOWFLAKE_RE.test(id)).slice(0, 25);
        const channels: DiscordChannelSummary[] = await Promise.all(
          validIds.map(async (id): Promise<DiscordChannelSummary> => {
            try {
              const info = await getJson(`${discordBase}/channels/${id}`, headers, [token], 'Discord', signal);
              if (!isRecord(info)) return { id, name: null, type: null };
              return {
                id,
                name: typeof info['name'] === 'string' ? info['name'] : null,
                type: typeof info['type'] === 'number' ? info['type'] : null,
              };
            } catch (err) {
              if (err instanceof IntegrationError && (err.code === 'forbidden' || err.code === 'rejected')) {
                return { id, name: null, type: null };
              }
              throw err;
            }
          }),
        );
        return { channels };
      },

      async readMessages(input, signal) {
        const channelId = input.channelId.trim();
        if (!SNOWFLAKE_RE.test(channelId)) {
          throw new IntegrationError('invalid_input', '"channelId" must be a valid Discord channel id.');
        }
        const limit = clampInt(input.limit, 25, 1, 50);
        const { token, headers } = discordHeaders();
        const raw = await getJson(
          `${discordBase}/channels/${channelId}/messages?limit=${String(limit)}`,
          headers,
          [token],
          'Discord',
          signal,
        );
        if (!Array.isArray(raw)) throw new IntegrationError('invalid_response', 'Discord returned an unexpected messages body.');
        const messages: DiscordMessageSummary[] = raw.flatMap((m) => {
          if (!isRecord(m) || typeof m['id'] !== 'string') return [];
          const authorObj = isRecord(m['author']) ? m['author'] : {};
          const author =
            typeof authorObj['global_name'] === 'string'
              ? authorObj['global_name']
              : typeof authorObj['username'] === 'string'
                ? authorObj['username']
                : 'unknown';
          return [
            {
              id: m['id'],
              author,
              timestamp: typeof m['timestamp'] === 'string' ? m['timestamp'] : '',
              content: clipText(typeof m['content'] === 'string' ? m['content'] : '', 2_000),
            },
          ];
        });
        const fullText = messages.map((m) => `[${m.timestamp}] ${m.author}: ${m.content}`).join('\n');
        return { channelId, messages, fullText };
      },
    },

    zitemaker: {
      read: (name, args, signal) => options.integrations.read(name, args, signal),
    },

    mcp: {
      async listTools(signal) {
        const client = mcpClient();
        const tools = await client.listTools(signal);
        const readSet = new Set(listOf(options.settings, MCP_KEYS.readTools));
        const allowedSet = new Set(listOf(options.settings, MCP_KEYS.tools));
        const decisionSet = decisionToolNamesFromSettings(options.settings);

        return {
          tools: tools.map((t) => {
            const allowedForRead =
              readSet.has(t.name) ||
              (allowedSet.has(t.name) &&
                t.annotations?.readOnlyHint === true &&
                t.annotations?.destructiveHint !== true &&
                !decisionSet.has(t.name));
            return {
              name: t.name,
              description: t.description,
              inputSchema: t.inputSchema,
              ...(t.annotations ? { annotations: t.annotations } : {}),
              allowedForRead,
            };
          }),
        };
      },

      async callRead(input, signal) {
        const tool = input.tool.trim();
        if (!tool) throw new IntegrationError('invalid_input', '"tool" must be non-empty.');
        const args = input.args ?? {};
        if (!isRecord(args)) throw new IntegrationError('invalid_input', '"args" must be an object.');
        if (JSON.stringify(args).length > MAX_MCP_ARG_CHARS) {
          throw new IntegrationError('invalid_input', '"args" exceeds maximum size.');
        }
        if ('idempotency_key' in args) {
          throw new IntegrationError('invalid_input', '"idempotency_key" cannot be passed by read calls.');
        }

        const token = secretOf(options.settings, MCP_KEYS.token);
        const { tools } = await this.listTools(signal);
        const matched = tools.find((t) => t.name === tool);
        if (!matched || !matched.allowedForRead) {
          throw new IntegrationError(
            'not_allowed',
            `"${tool}" is not cleared as a read-only MCP tool (add it to MCP_READ_TOOLS or mark it readOnlyHint: true in MCP_ALLOWED_TOOLS).`,
          );
        }

        const client = mcpClient();
        try {
          const result = await client.callTool(tool, args, signal);
          return {
            tool,
            isError: result.isError,
            value: result.value,
            text: scrub(result.text, [token]),
          };
        } catch (err) {
          if (err instanceof IntegrationError) {
            throw new IntegrationError(err.code, scrub(err.message, [token]), err.retryable);
          }
          throw err;
        }
      },
    },
  };
}
