import type { Evidence, OfferedAccount, ProposeBody } from "./types";

/** What a parent hands the panel to start a CRM draft request: the owner still reads, edits and submits it. */
export interface CrmDraftPrefill {
  readonly leadId: string;
  readonly leadName?: string;
  readonly kind?: "initial" | "follow_up";
  readonly subject?: string;
  readonly body?: string;
  /** Why this draft is worth sending, shown on the review card. */
  readonly reason?: string;
  readonly evidence?: readonly Evidence[];
}

/** The parts of a review item a draft can be started from. Anything else on the item is ignored. */
export interface ReviewItemLike {
  readonly leadId?: string | null;
  readonly leadName?: string | null;
  readonly title?: string | null;
  readonly summary?: string | null;
  readonly kind?: "initial" | "follow_up" | null;
  readonly suggestedDraft?: { readonly subject?: string | null; readonly body?: string | null } | null;
  readonly sources?: readonly { readonly label: string; readonly url?: string | null }[] | null;
}

const clean = (value: string | null | undefined): string | undefined => (value === null || value === undefined || value.trim() === "" ? undefined : value.trim());

/**
 * A draft request from a review item, or `null` when the item names no lead (a draft cannot be attached to nothing).
 * It only fills a form: nothing is sent or stored until the owner submits it.
 */
export function prefillFromReview(item: ReviewItemLike): CrmDraftPrefill | null {
  const leadId = clean(item.leadId);
  if (leadId === undefined) return null;
  const draft = item.suggestedDraft;
  const evidence = (item.sources ?? []).filter((s) => s.label.trim() !== "").map((s) => ({ label: s.label.trim(), url: s.url ?? null }));
  return {
    leadId,
    kind: item.kind ?? "follow_up",
    ...given("leadName", clean(item.leadName)),
    ...given("subject", clean(draft?.subject)),
    ...given("body", clean(draft?.body)),
    ...given("reason", clean(item.summary) ?? clean(item.title)),
    ...given("evidence", evidence.length === 0 ? undefined : evidence),
  };
}

/** A key only when it has a value, so the result never carries an `undefined` member. */
function given<K extends string, V>(key: K, value: V | undefined): { readonly [P in K]?: V } {
  return (value === undefined ? {} : { [key]: value }) as { readonly [P in K]?: V };
}

export interface DraftForm {
  readonly leadId: string;
  readonly kind: "initial" | "follow_up";
  readonly subject: string;
  readonly body: string;
}

export const formOf = (prefill: CrmDraftPrefill | null): DraftForm => ({ leadId: prefill?.leadId ?? "", kind: prefill?.kind ?? "follow_up", subject: prefill?.subject ?? "", body: prefill?.body ?? "" });

export function draftIssues(form: DraftForm): readonly string[] {
  const issues: string[] = [];
  if (form.leadId.trim() === "") issues.push("Say which lead this is for.");
  if (form.subject.trim() === "") issues.push("Add a subject.");
  else if (/[\r\n]/.test(form.subject)) issues.push("Keep the subject on one line.");
  if (form.body.trim() === "") issues.push("Write the email.");
  return issues;
}

/** The CRM account that can take a draft, if one is connected and the action is switched on. */
export const draftAccount = (accounts: readonly OfferedAccount[]): OfferedAccount | null =>
  accounts.find((a) => a.provider === "zitemaker" && a.operations.some((o) => o.name === "add_draft")) ?? null;

export function draftRequest(form: DraftForm, account: OfferedAccount, requestId: string, prefill: CrmDraftPrefill | null): ProposeBody {
  const reason = prefill?.reason;
  return {
    requestId,
    account: account.id,
    operation: "add_draft",
    payload: { lead_id: form.leadId.trim(), kind: form.kind, subject: form.subject.trim(), body: form.body.trim() },
    ...(reason === undefined ? {} : { reason }),
    ...(prefill?.evidence === undefined ? {} : { evidence: prefill.evidence }),
  };
}
