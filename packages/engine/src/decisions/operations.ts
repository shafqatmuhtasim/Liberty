/**
 * The only operations that can ever carry authority. Each is an explicit allowlist entry with a strict payload
 * schema: an operation or field that is not named here cannot be proposed, approved, granted or dispatched,
 * whatever a model, a page or an imported skill says. Human-only dashboard operations (approve_draft,
 * mark_sent, ...) are deliberately absent.
 */
import type { AccountConfig, McpToolConfig, Preview, PreviewField, ProviderId, Risk, TargetRef } from './model';
import type { Field, Out, Parse, Shape } from './schema';
import { bool, email, finite, httpUrl, id, int, line, list, object, oneOf, opt, req, text } from './schema';

type Payload = Readonly<Record<string, unknown>>;

export interface OperationSpec {
  readonly provider: ProviderId;
  readonly name: string;
  readonly label: string;
  readonly risk: Risk;
  /** The proposer must say what it read the target as, so a later change is detectable. */
  readonly revisioned: boolean;
  /** Where a successful dispatch leaves the work: done, or waiting on a human at the provider. */
  readonly afterApply: 'applied' | 'awaiting_review';
  /** What a standing grant has to pin down for this operation. */
  readonly grantPins: 'targets' | 'recipients';
  readonly parse: Parse<Payload>;
  target(payload: Payload, requestId: string): TargetRef;
  recipients(payload: Payload): readonly string[];
  describe(payload: Payload, account: AccountConfig, targetLabel: string | null): Preview;
}

interface FieldLook {
  readonly key: string;
  readonly label: string;
  readonly multiline?: boolean;
  readonly editable?: boolean;
}

interface OpDefinition<S extends Shape> {
  readonly provider: ProviderId;
  readonly name: string;
  readonly label: string;
  readonly risk?: Risk;
  readonly revisioned: boolean;
  readonly afterApply?: 'applied' | 'awaiting_review';
  readonly grantPins: 'targets' | 'recipients';
  readonly shape: S;
  readonly fields: readonly FieldLook[];
  target(payload: Out<S>, requestId: string): TargetRef;
  recipients?(payload: Out<S>): readonly string[];
  destination(payload: Out<S>, account: AccountConfig, targetLabel: string | null): string;
  title(payload: Out<S>): string;
}

const shown = (value: unknown): string => (Array.isArray(value) ? value.join(', ') : value === undefined || value === null ? '' : String(value));

function fieldsOf(payload: Payload, looks: readonly FieldLook[]): readonly PreviewField[] {
  return looks
    .filter((look) => payload[look.key] !== undefined)
    .map((look) => ({ key: look.key, label: look.label, value: shown(payload[look.key]), multiline: look.multiline === true, editable: look.editable === true }));
}

function defineOp<S extends Shape>(def: OpDefinition<S>): OperationSpec {
  const recipients = (p: Payload) => def.recipients?.(p as Out<S>) ?? [];
  return {
    provider: def.provider,
    name: def.name,
    label: def.label,
    risk: def.risk ?? 'standard',
    revisioned: def.revisioned,
    afterApply: def.afterApply ?? 'applied',
    grantPins: def.grantPins,
    parse: object(def.shape) as unknown as Parse<Payload>,
    target: (p, requestId) => def.target(p as Out<S>, requestId),
    recipients,
    describe: (p, account, targetLabel) => ({
      title: def.title(p as Out<S>),
      destination: def.destination(p as Out<S>, account, targetLabel),
      recipients: recipients(p),
      fields: fieldsOf(p, def.fields),
    }),
  };
}

const lower = (values: readonly string[]): readonly string[] => values.map((v) => v.toLowerCase());
const labelled = (label: string | null, idText: string): string => (label === null ? idText : `${label} (${idText})`);

const ZITEMAKER: readonly OperationSpec[] = [
  defineOp({
    provider: 'zitemaker',
    name: 'add_draft',
    label: 'Submit a draft for review',
    revisioned: true,
    afterApply: 'awaiting_review',
    grantPins: 'targets',
    shape: { lead_id: req(id), kind: req(oneOf('initial', 'follow_up')), subject: req(line(1, 300)), body: req(text(1, 20_000)) },
    fields: [
      { key: 'kind', label: 'Type' },
      { key: 'subject', label: 'Subject', editable: true },
      { key: 'body', label: 'Body', multiline: true, editable: true },
    ],
    target: (p) => ({ kind: 'lead', id: p.lead_id }),
    title: (p) => `Submit ${p.kind === 'initial' ? 'first email' : 'follow-up'} draft`,
    destination: (p, account, label) => `${account.label} · lead ${labelled(label, p.lead_id)} · review queue (a person approves and sends)`,
  }),
  defineOp({
    provider: 'zitemaker',
    name: 'add_lead',
    label: 'Add a lead',
    revisioned: true,
    grantPins: 'targets',
    shape: {
      business_name: req(line(1, 200)),
      contact_name: opt(line(1, 200)),
      email: opt(email),
      other_emails: opt(list(email, 0, 5)),
      website: opt(line(1, 300)),
      city: opt(line(1, 120)),
      state: opt(line(1, 120)),
      niche: opt(line(1, 120)),
      source: opt(line(1, 200)),
      source_urls: opt(list(httpUrl, 0, 10)),
      problem_spotted: opt(text(1, 2000)),
      notes: opt(text(1, 4000)),
    },
    fields: [
      { key: 'business_name', label: 'Business', editable: true },
      { key: 'website', label: 'Website', editable: true },
      { key: 'email', label: 'Email', editable: true },
      { key: 'city', label: 'City', editable: true },
      { key: 'niche', label: 'Niche', editable: true },
      { key: 'source_urls', label: 'Sources' },
      { key: 'problem_spotted', label: 'Observation', multiline: true, editable: true },
      { key: 'notes', label: 'Notes', multiline: true, editable: true },
    ],
    target: (p) => ({ kind: 'prospect', id: prospectKey(p.website, p.business_name) }),
    title: (p) => `Add lead: ${p.business_name}`,
    destination: (_p, account) => `${account.label} · new lead (a duplicate returns the existing lead)`,
  }),
];

/** One normalised identity per prospect, so the duplicate check and the decision talk about the same thing. */
export function prospectKey(website: string | undefined, businessName: string): string {
  const host = website?.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0] ?? '';
  return host === '' ? `name:${businessName.toLowerCase().replace(/\s+/g, ' ')}` : `site:${host}`;
}

const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const repo: Parse<string> = (raw) => {
  const parsed = line(3, 201)(raw);
  return parsed.ok && !REPO.test(parsed.value) ? { ok: false, error: 'must look like owner/name' } : parsed;
};

const GITHUB: readonly OperationSpec[] = [
  defineOp({
    provider: 'github',
    name: 'comment_issue',
    label: 'Comment on an issue or pull request',
    // The GitHub adapter has no read for an issue's state, so a revision could never be observed and a required one
    // would make this operation impossible to approve. The repository allowlist and the account binding still apply.
    revisioned: false,
    grantPins: 'targets',
    shape: { repo: req(repo), number: req(int(1, 10_000_000)), body: req(text(1, 65_000)) },
    fields: [{ key: 'body', label: 'Comment', multiline: true, editable: true }],
    target: (p) => ({ kind: 'issue', id: `${p.repo}#${String(p.number)}` }),
    title: (p) => `Comment on ${p.repo}#${String(p.number)}`,
    destination: (p, account) => `${account.label} · ${p.repo}#${String(p.number)} (public to everyone who can see it)`,
  }),
  defineOp({
    provider: 'github',
    name: 'create_issue',
    label: 'Open an issue',
    revisioned: false,
    grantPins: 'targets',
    shape: { repo: req(repo), title: req(line(1, 256)), body: opt(text(1, 65_000)) },
    fields: [
      { key: 'title', label: 'Title', editable: true },
      { key: 'body', label: 'Description', multiline: true, editable: true },
    ],
    target: (p) => ({ kind: 'repo', id: p.repo }),
    title: (p) => `Open an issue in ${p.repo}`,
    destination: (p, account) => `${account.label} · ${p.repo}`,
  }),
];

const GMAIL: readonly OperationSpec[] = (['send_message', 'create_draft'] as const).map(name => {
  const draft = name === 'create_draft';
  return defineOp({
    provider: 'gmail', name,
    label: draft ? 'Save Gmail draft' : 'Send an email',
    revisioned: false,
    grantPins: 'recipients',
    shape: { to: req(list(email, 1, 5)), subject: req(line(1, 300)), body: req(text(1, 50_000)) },
    fields: [
      { key: 'to', label: 'To', editable: false },
      { key: 'subject', label: 'Subject', editable: true },
      { key: 'body', label: 'Body', multiline: true, editable: true },
    ],
    target: (_payload, requestId) => ({ kind: 'new_message', id: requestId }),
    recipients: payload => lower(payload.to),
    title: payload => `${draft ? 'Save Gmail draft' : 'Send email'}: ${payload.subject}`,
    destination: (_payload, account) => `${account.label} · ${draft ? 'saved in Drafts' : 'sent from this mailbox'}`,
  });
});

const DISCORD: readonly OperationSpec[] = [
  defineOp({
    provider: 'discord',
    name: 'post_message',
    label: 'Post a message',
    revisioned: false,
    grantPins: 'recipients',
    shape: { channel_id: req(id), content: req(text(1, 2000)) },
    fields: [{ key: 'content', label: 'Message', multiline: true, editable: true }],
    target: (p) => ({ kind: 'channel', id: p.channel_id }),
    recipients: (p) => [p.channel_id.toLowerCase()],
    title: (p) => `Post to channel ${p.channel_id}`,
    destination: (p, account) => `${account.label} · channel ${p.channel_id}`,
  }),
];

const BUILTIN: Readonly<Record<Exclude<ProviderId, 'mcp'>, readonly OperationSpec[]>> = {
  zitemaker: ZITEMAKER,
  github: GITHUB,
  gmail: GMAIL,
  discord: DISCORD,
};

/** Dashboard operations that only a person may perform. No account can enable them, as a tool or otherwise. */
const HUMAN_ONLY: ReadonlySet<string> = new Set(['approve_draft', 'reject_draft', 'mark_sent', 'revert_draft', 'approve_request', 'reject_request']);

/** A tool whose name suggests money, deletion or a permission change is fresh-only whatever its config says. */
const DANGEROUS_NAME = /(?:^|[_.\-/])(?:delete|remove|drop|destroy|purge|wipe|pay|payment|charge|refund|transfer|payout|withdraw|grant|revoke|invite|role|permission|admin|sudo)(?:[_.\-/]|$)/i;

function mcpField(config: McpToolConfig['properties'][string]): Field {
  const max = Math.min(config.maxLength ?? 2000, 20_000);
  const parse: Parse<unknown> = config.type === 'number' ? finite : config.type === 'boolean' ? bool : config.multiline === true ? text(1, max) : line(1, max);
  return config.required === true ? req(parse) : opt(parse);
}

function mcpRisk(tool: McpToolConfig): Risk {
  return (tool.risk ?? 'standard') !== 'standard' || DANGEROUS_NAME.test(tool.tool) ? 'fresh' : 'standard';
}

function mcpUsable(tool: McpToolConfig): boolean {
  const target = tool.properties[tool.targetProperty];
  const recipients = tool.recipientsProperty === undefined ? undefined : tool.properties[tool.recipientsProperty];
  return tool.eligible && !HUMAN_ONLY.has(tool.tool) && target?.type === 'string' && (tool.recipientsProperty === undefined || recipients?.type === 'string');
}

function mcpSpec(tool: McpToolConfig): OperationSpec {
  const shape: Record<string, Field> = Object.fromEntries(Object.entries(tool.properties).map(([name, config]) => [name, mcpField(config)]));
  const text1 = (p: Payload, key: string): string => shown(p[key]);
  return {
    provider: 'mcp',
    name: tool.tool,
    label: tool.label,
    risk: mcpRisk(tool),
    revisioned: false,
    afterApply: 'applied',
    grantPins: tool.recipientsProperty === undefined ? 'targets' : 'recipients',
    parse: object(shape) as Parse<Payload>,
    target: (p) => ({ kind: `mcp:${tool.tool}`, id: text1(p, tool.targetProperty) }),
    recipients: (p) => (tool.recipientsProperty === undefined ? [] : lower([text1(p, tool.recipientsProperty)])),
    describe: (p, account) => ({
      title: tool.label,
      destination: `${account.label} · ${tool.tool} · ${text1(p, tool.targetProperty)}`,
      recipients: tool.recipientsProperty === undefined ? [] : lower([text1(p, tool.recipientsProperty)]),
      fields: Object.entries(tool.properties)
        .filter(([name]) => p[name] !== undefined)
        .map(([name, config]) => ({ key: name, label: name, value: shown(p[name]), multiline: config.multiline === true, editable: config.type === 'string' })),
    }),
  };
}

export type Resolution = { readonly ok: true; readonly account: AccountConfig; readonly spec: OperationSpec } | { readonly ok: false; readonly why: 'unknown_account' | 'unknown_operation' };

function specFor(account: AccountConfig, operation: string): OperationSpec | null {
  if (account.provider === 'mcp') {
    const tool = account.mcp?.find((t) => t.tool === operation);
    return tool !== undefined && mcpUsable(tool) ? mcpSpec(tool) : null;
  }
  return BUILTIN[account.provider].find((s) => s.name === operation) ?? null;
}

/** The single gate: an account the owner configured, with that operation switched on, and a spec that exists for it. */
export function resolveOperation(accounts: readonly AccountConfig[], accountId: string, operation: string): Resolution {
  const account = accounts.find((a) => a.id === accountId && a.enabled !== false);
  if (account === undefined) return { ok: false, why: 'unknown_account' };
  const spec = HUMAN_ONLY.has(operation) || !account.operations.includes(operation) ? null : specFor(account, operation);
  return spec === null ? { ok: false, why: 'unknown_operation' } : { ok: true, account, spec };
}

/** Everything an account could be asked to do, for a client to offer. Unusable MCP tools are left out. */
export function offeredOperations(account: AccountConfig): readonly { readonly name: string; readonly label: string; readonly risk: Risk }[] {
  return account.operations.flatMap((name) => {
    const spec = account.enabled === false || HUMAN_ONLY.has(name) ? null : specFor(account, name);
    return spec === null ? [] : [{ name, label: spec.label, risk: spec.risk }];
  });
}
