import type { StreamRef } from "@liberty/domain";
import { useEffect, useMemo, useState } from "react";
import type { DecisionsApi } from "./api";
import { DraftRequest } from "./draft-request";
import type { DecisionHandlers } from "./decisions-view";
import { DecisionsView } from "./decisions-view";
import { prioritize } from "./order";
import type { CrmDraftPrefill } from "./prefill";
import { draftAccount } from "./prefill";
import type { ActionResult, DecisionWire, ProposeBody } from "./types";
import { useDecisions } from "./use-decisions";

export interface DecisionsPanelProps {
  readonly stream: StreamRef;
  /** A CRM draft to start from, for example from a review item. It only fills the form; the owner still submits it. */
  readonly prefill?: CrmDraftPrefill | null;
  /** Called after the prefill is submitted or dismissed, so the parent can stop passing it. */
  readonly onPrefillHandled?: () => void;
  /** For tests and previews. The default talks to this server. */
  readonly api?: DecisionsApi;
}

const useNow = (everyMs: number): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
};

/**
 * What needs the owner's decision about actions outside Liberty, and the standing permissions they have given.
 * Allowing, editing, denying and revoking all go to the server, which re-checks the account, the exact content and
 * the target before anything is sent. This panel shows what the server says and never infers delivery.
 */
export function DecisionsPanel({ stream, prefill = null, onPrefillHandled, api }: DecisionsPanelProps) {
  const handle = useDecisions(api);
  const { model, run } = handle;
  const now = useNow(30_000);
  const [composing, setComposing] = useState(false);
  const attention = useMemo(() => prioritize(model.attention, stream), [model.attention, stream]);

  useEffect(() => {
    if (prefill !== null) setComposing(true);
  }, [prefill]);

  const handlers: DecisionHandlers = {
    approve: (d, grant) => void run(d.id, () => handle.api.approve(d.id, d.hash, grant)),
    deny: (d) => void run(d.id, () => handle.api.deny(d.id, d.hash)),
    edit: (d, changes, hash) => run(d.id, () => handle.api.edit(d.id, hash, changes)).then((settled) => settled?.ok === true),
    retry: (d) => void run(d.id, () => handle.api.retry(d.id)),
    verify: (d) => void run(d.id, () => handle.api.verify(d.id)),
    revoke: (id) => {
      void handle.api.revokeGrant(id).then((result) => {
        handle.say(result.ok ? "Permission revoked. Anything it had approved but not yet sent is back to you." : "Could not revoke it. Try again.");
        return handle.reload();
      });
    },
  };

  const close = () => {
    setComposing(false);
    onPrefillHandled?.();
  };
  const submit = (body: ProposeBody): Promise<ActionResult<DecisionWire>> => handle.api.propose(body);

  const form = composing ? (
    <DraftRequest
      accounts={model.accounts}
      prefill={prefill}
      onSubmit={submit}
      onSubmitted={() => {
        handle.say("Added for your decision below. Nothing has been sent.");
        close();
        void handle.reload();
      }}
      onClose={close}
    />
  ) : null;

  return (
    <DecisionsView
      model={model}
      attention={attention}
      busy={handle.busy}
      now={now}
      message={handle.message}
      handlers={handlers}
      form={form}
      canRequest={!composing && (!model.loaded || draftAccount(model.accounts) !== null)}
      onRequest={() => setComposing(true)}
    />
  );
}
