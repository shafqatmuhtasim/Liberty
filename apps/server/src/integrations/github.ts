import { asPayload, defineOp, done, fixedOps, listOf, requireText, secretOf, sha, type AdapterContext, type EffectAdapter } from './effect-kit';
import { isRecord, parseJson, sendHttp, statusFailure, type HttpLimits } from './http';
import { IntegrationError, type EffectResult, type FetchLike, type IntegrationSettings, type ReconcileResult } from './types';

/**
 * GitHub, for two things: open an issue, or comment on one, in a repository the operator listed under "Repositories
 * Liberty may write to". GitHub has no idempotency key, so every body ends with a hidden marker derived from the operation
 * key, and a retry looks for that marker before writing again.
 */

export const GITHUB_KEYS = { token: 'GITHUB_TOKEN', repos: 'GITHUB_WRITE_REPOS' } as const;
const DEFAULT_BASE = 'https://api.github.com';
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PAGE = 30;

interface IssueInput {
  readonly repo: string;
  readonly title: string;
  readonly body: string;
}

interface CommentInput {
  readonly repo: string;
  readonly number: number;
  readonly body: string;
}

const markerOf = (operationKey: string): string => `<!-- liberty-op:${sha(operationKey, 24)} -->`;
const withMarker = (body: string, operationKey: string): string => `${body.trimEnd()}\n\n${markerOf(operationKey)}`;

function repoOf(p: Readonly<Record<string, unknown>>, allowed: readonly string[]): string {
  const repo = requireText(p, 'repo', 140);
  if (!REPO.test(repo)) throw new IntegrationError('invalid_input', '"repo" must look like owner/name.');
  if (!allowed.some((entry) => entry.toLowerCase() === repo.toLowerCase())) throw new IntegrationError('not_allowed', 'That repository is not on the list Liberty may write to in Settings > Connectors.');
  return repo;
}

function prepareIssue(payload: unknown, allowed: readonly string[]): IssueInput {
  const p = asPayload(payload, ['repo', 'title', 'body']);
  const body = p['body'] === undefined ? '' : requireText(p, 'body', 60_000);
  return { repo: repoOf(p, allowed), title: requireText(p, 'title', 256).trim(), body };
}

function prepareComment(payload: unknown, allowed: readonly string[]): CommentInput {
  const p = asPayload(payload, ['repo', 'number', 'body']);
  const number = p['number'];
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) throw new IntegrationError('invalid_input', '"number" must be an issue or pull request number.');
  return { repo: repoOf(p, allowed), number, body: requireText(p, 'body', 60_000) };
}

export interface GithubOptions {
  readonly settings: IntegrationSettings;
  readonly fetch: FetchLike;
  readonly limits: HttpLimits;
  readonly base?: string | undefined;
}

export function createGithubAdapter(options: GithubOptions): EffectAdapter {
  const base = options.base ?? DEFAULT_BASE;
  const host = new URL(base).host;
  const allowed = () => listOf(options.settings, GITHUB_KEYS.repos);
  const call = async (method: 'GET' | 'POST', path: string, body: unknown, signal: AbortSignal): Promise<unknown> => {
    const token = secretOf(options.settings, GITHUB_KEYS.token);
    if (token === '') throw new IntegrationError('not_configured', 'Add the GitHub token in Settings > Connectors.');
    const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'liberty', 'content-type': 'application/json' };
    const response = await sendHttp(options.fetch, { url: `${base}${path}`, method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, signal, options.limits);
    if (response.status < 200 || response.status >= 300) throw statusFailure(response.status, host, [token], response.text);
    return parseJson(response.text, 'GitHub');
  };
  const login = async (signal: AbortSignal): Promise<string> => {
    const me = await call('GET', '/user', undefined, signal);
    if (!isRecord(me) || typeof me['login'] !== 'string') throw new IntegrationError('invalid_response', 'GitHub did not report which user this token belongs to.');
    return me['login'].toLowerCase();
  };
  const created = (json: unknown, label: string): Readonly<Record<string, unknown>> => {
    if (!isRecord(json) || typeof json['html_url'] !== 'string') throw new IntegrationError('invalid_response', `GitHub did not confirm the ${label}.`);
    return json;
  };
  const carrying = (rows: unknown, ctx: AdapterContext): Readonly<Record<string, unknown>> | undefined =>
    (Array.isArray(rows) ? rows : []).find((row): row is Readonly<Record<string, unknown>> => isRecord(row) && typeof row['body'] === 'string' && row['body'].includes(markerOf(ctx.operationKey)));
  const verdict = (rows: unknown, found: ReconcileResult | null): ReconcileResult =>
    found ?? (Array.isArray(rows) && rows.length < PAGE ? { status: 'not_applied' } : { status: 'unknown', message: 'It is not among the latest results. Look in the repository before writing again.', retrySafe: false });

  const issue = defineOp<IssueInput>({
    prepare: (payload) => prepareIssue(payload, allowed()),
    async send(input, ctx): Promise<EffectResult> {
      const json = created(await call('POST', `/repos/${input.repo}/issues`, { title: input.title, body: withMarker(input.body, ctx.operationKey) }, ctx.signal), 'issue');
      return done({ provider: 'github', operation: 'create_issue', id: `${input.repo}#${String(json['number'])}`, account: ctx.account, url: String(json['html_url']), detail: { repo: input.repo } });
    },
    async reconcile(input, ctx): Promise<ReconcileResult> {
      const rows = await call('GET', `/repos/${input.repo}/issues?state=all&sort=created&direction=desc&per_page=${String(PAGE)}`, undefined, ctx.signal);
      const row = carrying(rows, ctx);
      const found: ReconcileResult | null = row ? { status: 'applied', receipt: { provider: 'github', operation: 'create_issue', id: `${input.repo}#${String(row['number'])}`, account: ctx.account, url: String(row['html_url']), detail: { repo: input.repo } } } : null;
      return verdict(rows, found);
    },
  });

  const comment = defineOp<CommentInput>({
    prepare: (payload) => prepareComment(payload, allowed()),
    async send(input, ctx): Promise<EffectResult> {
      const json = created(await call('POST', `/repos/${input.repo}/issues/${String(input.number)}/comments`, { body: withMarker(input.body, ctx.operationKey) }, ctx.signal), 'comment');
      return done({ provider: 'github', operation: 'comment_issue', id: `${input.repo}#${String(input.number)}/comment/${String(json['id'])}`, account: ctx.account, url: String(json['html_url']), detail: { repo: input.repo } });
    },
    async reconcile(input, ctx): Promise<ReconcileResult> {
      const rows = await call('GET', `/repos/${input.repo}/issues/comments?sort=created&direction=desc&per_page=${String(PAGE)}`, undefined, ctx.signal);
      const row = carrying(rows, ctx);
      const found: ReconcileResult | null = row ? { status: 'applied', receipt: { provider: 'github', operation: 'comment_issue', id: `${input.repo}#${String(input.number)}/comment/${String(row['id'])}`, account: ctx.account, url: String(row['html_url']), detail: { repo: input.repo } } } : null;
      return verdict(rows, found);
    },
  });

  return {
    provider: 'github',
    retrySafe: false,
    ...fixedOps({ create_issue: issue, comment_issue: comment }),
    configured: () => secretOf(options.settings, GITHUB_KEYS.token) !== '',
    async account(signal) {
      return `github:${await login(signal)}`;
    },
    secrets: () => [secretOf(options.settings, GITHUB_KEYS.token)],
  };
}
