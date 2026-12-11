import { asPayload, defineOp, done, fixedOps, requireText, secretOf, type AdapterContext, type EffectAdapter } from './effect-kit';
import { IntegrationError, type EffectResult, type IntegrationSettings, type ReconcileResult } from './types';
import { readZitemakerConfig, ZITEMAKER_KEYS, type ZitemakerClient } from './zitemaker';
import { parseDraft, parseLead, type ZmLead } from './zitemaker-schema';
import { gradeLead, siteKey } from './zitemaker-match';

/**
 * The two dashboard writes Liberty may perform: a new lead, and one email draft for an existing lead. Approving a draft,
 * rejecting it and marking it sent are human-only in the dashboard and are not reachable from here. Nor is overriding a
 * duplicate, choosing a lead's owner, or recording an email as already sent.
 */

const LEAD_TEXT = ['contact_name', 'website', 'city', 'state', 'niche', 'source', 'problem_spotted', 'notes', 'expected_package'] as const;
const LEAD_URLS = ['mockup_url'] as const;
const LEAD_FIELDS = ['business_name', 'email', 'other_emails', 'source_urls', 'population', 'google_rating', 'google_review_count', ...LEAD_TEXT, ...LEAD_URLS];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function optionalText(p: Readonly<Record<string, unknown>>, key: string, max = 2_000): string | null | undefined {
  const value = p[key];
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) throw new IntegrationError('invalid_input', `"${key}" must be non-empty text of at most ${String(max)} characters, or null.`);
  return value.trim();
}

function textList(p: Readonly<Record<string, unknown>>, key: string, check: (each: string) => boolean): string[] | undefined {
  const value = p[key];
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 20 || !value.every((each) => typeof each === 'string' && check(each))) throw new IntegrationError('invalid_input', `"${key}" must be a short list of valid entries.`);
  return value as string[];
}

function wholeNumber(p: Readonly<Record<string, unknown>>, key: string, max: number): number | null | undefined {
  const value = p[key];
  if (value === undefined || value === null) return value;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) throw new IntegrationError('invalid_input', `"${key}" must be a whole number from 0 to ${String(max)}.`);
  return value;
}

function isHttpUrl(text: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(text).protocol);
  } catch {
    return false;
  }
}

export interface LeadInput {
  readonly [field: string]: unknown;
  readonly business_name: string;
}

function prepareLead(payload: unknown): LeadInput {
  const p = asPayload(payload, LEAD_FIELDS);
  const out: Record<string, unknown> = { business_name: requireText(p, 'business_name', 300).trim() };
  for (const key of LEAD_TEXT) out[key] = optionalText(p, key);
  out['mockup_url'] = optionalText(p, 'mockup_url');
  const email = optionalText(p, 'email', 320);
  if (typeof email === 'string' && !EMAIL.test(email)) throw new IntegrationError('invalid_input', '"email" is not an email address.');
  out['email'] = email;
  out['other_emails'] = textList(p, 'other_emails', (each) => EMAIL.test(each));
  out['source_urls'] = textList(p, 'source_urls', isHttpUrl);
  out['population'] = wholeNumber(p, 'population', 100_000_000);
  out['google_review_count'] = wholeNumber(p, 'google_review_count', 10_000_000);
  const rating = p['google_rating'];
  if (rating !== undefined && rating !== null && !(typeof rating === 'number' && rating >= 0 && rating <= 5)) throw new IntegrationError('invalid_input', '"google_rating" must be from 0 to 5.');
  out['google_rating'] = rating;
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined)) as LeadInput;
}

export interface DraftInput {
  readonly lead_id: string;
  readonly kind: 'initial' | 'follow_up';
  readonly subject: string;
  readonly body: string;
}

function prepareDraft(payload: unknown): DraftInput {
  const p = asPayload(payload, ['lead_id', 'kind', 'subject', 'body']);
  const kind = p['kind'];
  if (kind !== 'initial' && kind !== 'follow_up') throw new IntegrationError('invalid_input', '"kind" must be "initial" or "follow_up".');
  return { lead_id: requireText(p, 'lead_id', 100), kind, subject: requireText(p, 'subject', 300).trim(), body: requireText(p, 'body', 20_000).trim() };
}

const summaryOf = (lead: ZmLead): string => `${lead.business_name}${lead.website ? ` (${lead.website})` : ''}, stage ${lead.stage}`;

async function existingLead(client: ZitemakerClient, id: string, signal: AbortSignal) {
  try {
    const lead = await client.read('get_lead', { lead_id: id }, signal);
    return { id, summary: summaryOf(lead), stage: lead.stage, website: lead.website };
  } catch {
    return { id, summary: 'An existing lead (its details could not be read)' };
  }
}

/** A write whose answer we cannot read after the dashboard accepted the call is ambiguous, not failed. */
const unreadable = (what: string): EffectResult => ({ status: 'unknown', code: 'invalid_response', message: `${what} The dashboard answered in a form Liberty could not read.`, retrySafe: true });

async function runWrite(
  client: ZitemakerClient,
  tool: 'add_lead' | 'add_draft',
  args: Readonly<Record<string, unknown>>,
  ctx: AdapterContext,
  onOk: (value: unknown) => EffectResult,
): Promise<EffectResult> {
  const who = await client.identity(ctx.signal);
  if (who.crm !== 'write') return { status: 'denied', code: 'forbidden', message: 'The dashboard agent does not have CRM write access.' };
  if (who.account !== ctx.account) return { status: 'denied', code: 'account_mismatch', message: 'The dashboard agent changed while this was being sent.' };
  const outcome = await client.call(tool, { ...args, idempotency_key: ctx.operationKey }, ctx.signal);
  switch (outcome.status) {
    case 'ok':
      try {
        return onOk(outcome.value);
      } catch {
        return unreadable('The dashboard accepted the call.');
      }
    case 'pending_approval':
      return { status: 'pending_approval', account: ctx.account, approvalId: outcome.approvalId };
    default:
      return outcomeFailure(client, outcome, ctx);
  }
}

async function outcomeFailure(client: ZitemakerClient, outcome: { readonly code: string; readonly message: string; readonly existingId: string | null }, ctx: AdapterContext): Promise<EffectResult> {
  if (outcome.code === 'duplicate') {
    const existing = outcome.existingId ? await existingLead(client, outcome.existingId, ctx.signal) : { id: 'unknown', summary: 'An existing lead (the dashboard did not say which)' };
    return { status: 'duplicate', account: ctx.account, existing };
  }
  const message = outcome.message === '' ? 'The dashboard refused the call.' : outcome.message.slice(0, 200);
  if (outcome.code === 'forbidden' || outcome.code === 'not_visible') return { status: 'denied', code: 'forbidden', message };
  return { status: 'failed', code: outcome.code === 'invalid' ? 'invalid_input' : 'provider_error', message, retryable: false };
}

function leadReceipt(ctx: AdapterContext, lead: ZmLead): EffectResult {
  return done({ provider: 'zitemaker', operation: 'add_lead', id: lead.id, account: ctx.account, detail: { business_name: lead.business_name, stage: lead.stage } });
}

const addLead = (client: ZitemakerClient) =>
  defineOp<LeadInput>({
    prepare: prepareLead,
    send: (input, ctx) => runWrite(client, 'add_lead', input, ctx, (value) => leadReceipt(ctx, parseLead(value))),
    async reconcile(input, ctx): Promise<ReconcileResult> {
      const website = typeof input['website'] === 'string' ? input['website'] : '';
      const found = await client.read('find_leads', { query: siteKey(website)?.key ?? input.business_name, limit: 100 }, ctx.signal);
      const match = found.items.find((lead) => gradeLead({ name: input.business_name, website }, lead) === 'existing');
      if (match) return { status: 'duplicate', account: ctx.account, existing: { id: match.id, summary: summaryOf(match), stage: match.stage, website: match.website } };
      return { status: 'unknown', message: 'The dashboard has no matching lead. Sending again with the same operation key cannot create a second one.', retrySafe: true };
    },
  });

const addDraft = (client: ZitemakerClient) =>
  defineOp<DraftInput>({
    prepare: prepareDraft,
    send: (input, ctx) =>
      runWrite(client, 'add_draft', { ...input }, ctx, (value) => {
        const draft = parseDraft(value);
        return done({ provider: 'zitemaker', operation: 'add_draft', id: draft.id, account: ctx.account, detail: { lead_id: draft.lead_id, status: draft.status, kind: draft.kind } });
      }),
    async reconcile(input, ctx): Promise<ReconcileResult> {
      const lead = await client.read('get_lead', { lead_id: input.lead_id }, ctx.signal);
      const draft = lead.drafts.find((each) => each.kind === input.kind && each.subject === input.subject && each.body === input.body);
      if (draft) return { status: 'applied', receipt: { provider: 'zitemaker', operation: 'add_draft', id: draft.id, account: ctx.account, detail: { lead_id: draft.lead_id, status: draft.status, kind: draft.kind } } };
      return { status: 'unknown', message: 'No matching draft is on the lead. Sending again with the same operation key is safe.', retrySafe: true };
    },
  });

export function createZitemakerAdapter(client: ZitemakerClient, settings: IntegrationSettings): EffectAdapter {
  return {
    provider: 'zitemaker',
    retrySafe: true,
    ...fixedOps({ add_lead: addLead(client), add_draft: addDraft(client) }),
    configured: () => secretOf(settings, ZITEMAKER_KEYS.url) !== '' && secretOf(settings, ZITEMAKER_KEYS.agentKey) !== '',
    async account(signal) {
      readZitemakerConfig(settings);
      return (await client.identify(signal)).account;
    },
    secrets: () => [secretOf(settings, ZITEMAKER_KEYS.agentKey)],
  };
}
