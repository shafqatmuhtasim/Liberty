import { Button, ToneTag } from "@liberty/ds";
import type { ReactNode } from "react";
import { SectionHead } from "../../shell/parts";
import { Well } from "../parts";
import { DecisionCard } from "./decision-card";
import { GrantsList } from "./grants-list";
import type { DecisionsModel } from "./use-decisions";
import type { DecisionWire, GrantChoice } from "./types";

export interface DecisionHandlers {
  readonly approve: (decision: DecisionWire, grant?: GrantChoice) => void;
  readonly deny: (decision: DecisionWire) => void;
  readonly edit: (decision: DecisionWire, changes: Readonly<Record<string, string>>, hash: string) => void | Promise<boolean>;
  readonly retry: (decision: DecisionWire) => void;
  readonly verify: (decision: DecisionWire) => void;
  readonly revoke: (grantId: string) => void;
}

export interface DecisionsViewProps {
  readonly model: DecisionsModel;
  /** Attention items in the order to show them. */
  readonly attention: readonly DecisionWire[];
  readonly busy: ReadonlySet<string>;
  readonly now: number;
  readonly message: string | null;
  readonly handlers: DecisionHandlers;
  readonly form: ReactNode;
  readonly canRequest: boolean;
  readonly onRequest: () => void;
  readonly focusedId?: string | null;
}

const quiet = (decision: DecisionWire, attention: ReadonlySet<string>) => !attention.has(decision.id);

/** Everything the owner sees, with no state of its own: easy to render in any condition and to check. */
export function DecisionsView({ model, attention, busy, now, message, handlers, form, canRequest, onRequest, focusedId = null }: DecisionsViewProps) {
  const ids = new Set(attention.map((d) => d.id));
  const topRecent = model.recent.filter((d) => quiet(d, ids)).slice(0, 8);
  const focusedRecent =
    focusedId && !ids.has(focusedId) && !topRecent.some((d) => d.id === focusedId) ? model.recent.find((d) => d.id === focusedId) : undefined;
  const recent = focusedRecent ? [...topRecent, focusedRecent] : topRecent;
  const card = (decision: DecisionWire) => {
    const focused = focusedId === decision.id;
    return (
      <li
        key={decision.id}
        id={`decision-${decision.id}`}
        aria-current={focused ? "true" : undefined}
        tabIndex={focused ? -1 : undefined}
        className="rounded-card aria-[current=true]:outline-2 aria-[current=true]:outline-offset-2 aria-[current=true]:outline-focus"
      >
        <DecisionCard
          decision={decision}
          busy={busy.has(decision.id) || model.stale}
          now={now}
          onApprove={(grant) => handlers.approve(decision, grant)}
          onDeny={() => handlers.deny(decision)}
          onEdit={(changes, hash) => handlers.edit(decision, changes, hash)}
          onRetry={() => handlers.retry(decision)}
          onVerify={() => handlers.verify(decision)}
        />
      </li>
    );
  };
  return (
    <section aria-label="Decisions" className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHead title="Needs your decision">{attention.length === 0 ? null : <ToneTag tone="amber">{String(attention.length)}</ToneTag>}</SectionHead>
        {canRequest ? (
          <Button size="sm" onClick={onRequest}>
            New CRM draft
          </Button>
        ) : null}
      </div>
      <div aria-live="polite" role="status" className={model.stale || message ? "text-body-sm text-ink-2" : "sr-only"}>
        {model.stale ? "Cannot reach the server. This is the last copy, and nothing here can be approved until it reconnects." : message}
      </div>
      {form}
      {attention.length === 0 ? (
        <Well>{model.loaded ? "Nothing is waiting on you." : "Loading what needs a decision…"}</Well>
      ) : (
        <ul className="grid gap-3">{attention.map(card)}</ul>
      )}
      {recent.length === 0 ? null : (
        <div className="grid gap-3">
          <SectionHead title="Recent" />
          <ul className="grid gap-3">{recent.map(card)}</ul>
        </div>
      )}
      <div className="grid gap-3">
        <SectionHead title="Standing permissions" />
        <GrantsList grants={model.grants} now={now} busy={busy.has("grants")} onRevoke={handlers.revoke} />
      </div>
    </section>
  );
}
