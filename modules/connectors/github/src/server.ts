import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ConnectorContext, ConnectorDef, ConnectorId, ExternalDelta, ServerImpl, SpaceId } from '@liberty/module-sdk';
import { sealExternalText } from '@liberty/module-sdk';
import type { contract } from './contract';
import { GITHUB_TAGS, urgencyRules } from './contract';

const ID = 'github' as ConnectorId;
const API = 'https://api.github.com';
const MAX_PAGES = 3;
/** Marks that the two starter cards were handed out, so a re-sync does not hand them out again. */
export const STARTER_CURSOR = 'starter:1';

export interface GithubConfig {
  /** Repo full name (`owner/repo`, any case) → Space. */
  readonly spaces?: Readonly<Record<string, SpaceId>>;
  /** Your login, so webhooks can tell a review request or a mention is for you. */
  readonly login?: string;
}

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);

function configOf(raw: unknown): GithubConfig {
  if (!isRecord(raw)) return {};
  return { ...(isRecord(raw['spaces']) ? { spaces: raw['spaces'] as GithubConfig['spaces'] } : {}), ...(typeof raw['login'] === 'string' ? { login: raw['login'] } : {}) };
}

export function spaceMapping(config: unknown): ReadonlyMap<string, SpaceId> {
  const spaces = configOf(config).spaces ?? {};
  return new Map(
    Object.entries(spaces)
      .filter(([, space]) => typeof space === 'string' && space !== '')
      .map(([repo, space]) => [repo.toLowerCase(), space]),
  );
}

async function optionalSecret(ctx: ConnectorContext, name: string): Promise<string> {
  return ctx.secret(name).then(
    (s) => s.trim(),
    () => '',
  );
}

interface DeltaInput {
  readonly externalId: string;
  readonly revision: string;
  readonly repo: string;
  readonly sender: string;
  readonly subject: string;
  readonly raw: string;
  readonly tags: readonly string[];
  readonly mentionsMe?: boolean;
  readonly awaitingMe?: boolean;
}

function delta(d: DeltaInput): ExternalDelta {
  return {
    externalId: d.externalId,
    revision: d.revision,
    routeKey: d.repo.toLowerCase(),
    sender: sealExternalText(d.sender),
    subject: sealExternalText(d.subject),
    raw: sealExternalText(d.raw),
    facts: {
      mentionsMe: d.mentionsMe ?? false,
      senderLists: [],
      tags: d.tags,
      text: sealExternalText(`${d.subject}\n${d.raw}`),
      deadline: null,
      awaitingMe: d.awaitingMe ?? false,
    },
    event: null,
    deleted: false,
  };
}

export const STARTER_DELTAS: readonly ExternalDelta[] = [
  delta({
    externalId: 'starter:vaultshop:ci:142',
    revision: 'starter-1',
    repo: 'studio/vaultshop',
    sender: 'GitHub Actions',
    subject: 'CI failed on #142 · Add Stripe webhook retries',
    raw: 'The checkout-e2e job failed on pull request #142 (Add Stripe webhook retries) in studio/vaultshop. 3 of 112 tests failed: the payment confirmation step timed out after 30s. Merging is blocked until CI is green.',
    tags: ['ci_activity', GITHUB_TAGS.ciFailed, 'pullrequest'],
    awaitingMe: true,
  }),
  delta({
    externalId: 'starter:zitemaker-templates:review:57',
    revision: 'starter-1',
    repo: 'studio/zitemaker-templates',
    sender: 'lena-k',
    subject: 'Review requested on #57 · Portfolio template with dark mode',
    raw: 'lena-k requested your review on pull request #57 in studio/zitemaker-templates. It adds a portfolio template with a dark mode toggle across 14 files, aimed at Friday’s template drop.',
    tags: [GITHUB_TAGS.reviewRequested, 'pullrequest'],
    awaitingMe: true,
  }),
];

interface Notification {
  readonly id: string;
  readonly reason: string;
  readonly updated_at: string;
  readonly subject: { readonly title: string; readonly type: string };
  readonly repository: { readonly full_name: string };
}

const REASON_TEXT: Readonly<Record<string, string>> = {
  assign: 'you were assigned',
  author: 'you opened it',
  ci_activity: 'a workflow run you triggered finished',
  comment: 'you commented on it',
  manual: 'you subscribed',
  mention: 'you were mentioned',
  review_requested: 'your review was requested',
  security_alert: 'a security alert was raised',
  state_change: 'you changed its state',
  subscribed: 'you watch the repository',
  team_mention: 'your team was mentioned',
};

export function notificationDelta(n: Notification): ExternalDelta {
  const ciFailed = n.reason === 'ci_activity' && /fail|not successful|error|cancel/i.test(n.subject.title);
  const tags = [n.reason, n.subject.type.toLowerCase(), ...(ciFailed ? [GITHUB_TAGS.ciFailed] : [])];
  return delta({
    externalId: `notification:${n.id}`,
    revision: n.updated_at,
    repo: n.repository.full_name,
    sender: n.repository.full_name,
    subject: n.subject.title,
    raw: `${n.subject.type} in ${n.repository.full_name}: ${n.subject.title}. On your list because ${REASON_TEXT[n.reason] ?? n.reason.replace(/_/g, ' ')}.`,
    tags,
    mentionsMe: n.reason === 'mention' || n.reason === 'team_mention',
    awaitingMe: n.reason === 'review_requested' || n.reason === 'assign' || ciFailed,
  });
}

const nextLink = (link: string | null) => link?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
const sinceOf = (cursor: string | null) => (cursor && cursor !== STARTER_CURSOR && Number.isFinite(Date.parse(cursor)) ? cursor : null);

async function fetchNotifications(ctx: ConnectorContext, token: string, cursor: string | null): Promise<ExternalDelta[]> {
  const params = new URLSearchParams({ all: 'false', per_page: '50' });
  const since = sinceOf(cursor);
  if (since) params.set('since', since);
  const out: ExternalDelta[] = [];
  let url: string | null = `${API}/notifications?${params.toString()}`;
  for (let page = 0; url && page < MAX_PAGES; page++) {
    const res: Response = await fetch(url, {
      signal: ctx.signal,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'liberty-mirror' },
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for /notifications`);
    out.push(...((await res.json()) as Notification[]).map(notificationDelta));
    url = nextLink(res.headers.get('link'));
  }
  return out;
}

export async function sync(ctx: ConnectorContext, cursor: string | null): Promise<{ readonly deltas: readonly ExternalDelta[]; readonly cursor: string }> {
  const token = await optionalSecret(ctx, 'GITHUB_TOKEN');
  if (token === '') return { deltas: cursor === STARTER_CURSOR ? [] : STARTER_DELTAS, cursor: STARTER_CURSOR };
  const startedAt = new Date().toISOString();
  return { deltas: await fetchNotifications(ctx, token, cursor), cursor: startedAt };
}

/** Constant-time check of `X-Hub-Signature-256` against the shared webhook secret. */
export function verifySignature(secret: string, body: Uint8Array, header: string | undefined): boolean {
  if (!header?.startsWith('sha256=')) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const header = (headers: Readonly<Record<string, string>>, name: string) => Object.entries(headers).find(([k]) => k.toLowerCase() === name)?.[1];
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? String(v) : str(v));
const rec = (v: unknown): Readonly<Record<string, unknown>> => (isRecord(v) ? v : {});
const sameLogin = (a: unknown, login: string) => login !== '' && str(a).toLowerCase() === login.toLowerCase();

/** One webhook payload → at most one delta. Events nobody acts on map to nothing. */
export function webhookDeltas(event: string, payload: Readonly<Record<string, unknown>>, login: string): readonly ExternalDelta[] {
  const repo = str(rec(payload['repository'])['full_name']);
  const actor = str(rec(payload['sender'])['login']);
  const action = str(payload['action']);
  if (repo === '') return [];
  switch (event) {
    case 'pull_request': {
      const pr = rec(payload['pull_request']);
      if (action !== 'review_requested' || !sameLogin(rec(payload['requested_reviewer'])['login'], login)) return [];
      return [
        delta({
          externalId: `pr:${repo}#${num(pr['number'])}:review`,
          revision: str(pr['updated_at']),
          repo,
          sender: actor,
          subject: `Review requested on #${num(pr['number'])} · ${str(pr['title'])}`,
          raw: `${actor} requested your review on pull request #${num(pr['number'])} in ${repo}: ${str(pr['title'])}. ${str(pr['body'])}`,
          tags: [GITHUB_TAGS.reviewRequested, 'pullrequest'],
          awaitingMe: true,
        }),
      ];
    }
    case 'pull_request_review': {
      const pr = rec(payload['pull_request']);
      const review = rec(payload['review']);
      if (action !== 'submitted' || str(review['state']) !== 'changes_requested') return [];
      return [
        delta({
          externalId: `review:${num(review['id'])}`,
          revision: str(review['submitted_at']),
          repo,
          sender: actor,
          subject: `Changes requested on #${num(pr['number'])} · ${str(pr['title'])}`,
          raw: `${actor} requested changes on pull request #${num(pr['number'])} in ${repo}. ${str(review['body'])}`,
          tags: [GITHUB_TAGS.changesRequested, 'pullrequest'],
          awaitingMe: sameLogin(rec(pr['user'])['login'], login),
        }),
      ];
    }
    case 'workflow_run': {
      const run = rec(payload['workflow_run']);
      const conclusion = str(run['conclusion']);
      if (action !== 'completed' || (conclusion !== 'failure' && conclusion !== 'timed_out')) return [];
      return [
        delta({
          externalId: `run:${num(run['id'])}`,
          revision: str(run['updated_at']),
          repo,
          sender: str(run['name']) || 'GitHub Actions',
          subject: `${str(run['name'])} ${conclusion === 'failure' ? 'failed' : 'timed out'} on ${str(run['head_branch'])}`,
          raw: `The ${str(run['name'])} workflow ${conclusion === 'failure' ? 'failed' : 'timed out'} on ${str(run['head_branch'])} in ${repo} (run #${num(run['run_number'])}).`,
          tags: ['ci_activity', GITHUB_TAGS.ciFailed],
          awaitingMe: sameLogin(rec(run['actor'])['login'], login),
        }),
      ];
    }
    case 'issues': {
      const issue = rec(payload['issue']);
      if (action !== 'assigned' || !sameLogin(rec(payload['assignee'])['login'], login)) return [];
      return [
        delta({
          externalId: `issue:${repo}#${num(issue['number'])}:assigned`,
          revision: str(issue['updated_at']),
          repo,
          sender: actor,
          subject: `Assigned #${num(issue['number'])} · ${str(issue['title'])}`,
          raw: `${actor} assigned you issue #${num(issue['number'])} in ${repo}: ${str(issue['title'])}. ${str(issue['body'])}`,
          tags: [GITHUB_TAGS.assigned, 'issue'],
          awaitingMe: true,
        }),
      ];
    }
    case 'issue_comment': {
      const comment = rec(payload['comment']);
      const issue = rec(payload['issue']);
      const body = str(comment['body']);
      const mentioned = login !== '' && new RegExp(`(^|[^\\w-])@${login.replace(/[^\w-]/g, '')}\\b`, 'i').test(body);
      if (action !== 'created' || !mentioned) return [];
      return [
        delta({
          externalId: `comment:${num(comment['id'])}`,
          revision: str(comment['updated_at']),
          repo,
          sender: actor,
          subject: `Mentioned on #${num(issue['number'])} · ${str(issue['title'])}`,
          raw: body,
          tags: ['mention', 'comment'],
          mentionsMe: true,
        }),
      ];
    }
    case 'dependabot_alert':
    case 'secret_scanning_alert':
    case 'code_scanning_alert': {
      const alert = rec(payload['alert']);
      if (action !== 'created' && action !== 'reopened') return [];
      const advisory = rec(alert['security_advisory']);
      const title = str(advisory['summary']) || str(rec(alert['rule'])['description']) || str(alert['secret_type_display_name']) || 'Security alert';
      return [
        delta({
          externalId: `alert:${event}:${repo}:${num(alert['number'])}`,
          revision: str(alert['updated_at']) || str(alert['created_at']),
          repo,
          sender: 'GitHub security',
          subject: `Security alert in ${repo} · ${title}`,
          raw: `${title}. Severity: ${str(advisory['severity']) || str(rec(alert['rule'])['severity']) || 'unknown'}.`,
          tags: [GITHUB_TAGS.securityAlert],
          awaitingMe: true,
        }),
      ];
    }
    default:
      return [];
  }
}

export async function webhook(
  ctx: ConnectorContext,
  request: { readonly headers: Readonly<Record<string, string>>; readonly body: Uint8Array },
): Promise<readonly ExternalDelta[]> {
  const secret = await optionalSecret(ctx, 'GITHUB_WEBHOOK_SECRET');
  if (secret === '') throw new Error('GITHUB_WEBHOOK_SECRET is not set; unsigned webhooks are refused');
  if (!verifySignature(secret, request.body, header(request.headers, 'x-hub-signature-256'))) throw new Error('GitHub webhook signature does not match');
  const payload: unknown = JSON.parse(new TextDecoder().decode(request.body));
  return isRecord(payload) ? webhookDeltas(header(request.headers, 'x-github-event') ?? '', payload, configOf(ctx.config).login ?? '') : [];
}

export const githubConnector: ConnectorDef = { id: ID, sync, webhook, urgencyRules, spaceMapping };

export const server: ServerImpl<typeof contract> = { connectors: { github: githubConnector } };
