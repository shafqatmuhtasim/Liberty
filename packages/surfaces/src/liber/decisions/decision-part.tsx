import { Button } from "@liberty/ds";
import { useEffect, useSyncExternalStore } from "react";
import { useNow } from "../../shell/time";
import { DecisionCard } from "./decision-card";
import { useDecisionStore } from "./decision-runtime";

/** The approval card bound to one stored decision, wherever in the conversation it was made and however long ago. */
export function DecisionPart({ id }: { readonly id: string }) {
  const store = useDecisionStore();
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const now = useNow(30_000);
  useEffect(() => store.watch(id), [store, id]);

  const decision = snapshot.byId.get(id);
  const unreachable = snapshot.unreachable.has(id);
  if (snapshot.missing.has(id)) return <p className="text-caption text-ink-3">This approval request no longer exists.</p>;
  if (!decision) {
    return unreachable ? (
      <p role="alert" className="flex flex-wrap items-center gap-2 text-caption text-ink-3">
        Couldn’t load this approval request.
        <Button size="xs" onClick={() => void store.load(id)}>
          Try again
        </Button>
      </p>
    ) : (
      <p role="status" className="text-caption text-ink-3">
        Loading the approval request…
      </p>
    );
  }
  const { api } = store;
  return (
    <DecisionCard
      inline
      decision={decision}
      busy={snapshot.busy.has(id) || unreachable}
      now={now}
      note={unreachable ? "Can’t reach the server. This is the last copy, and nothing can be allowed until it reconnects." : (snapshot.notes.get(id) ?? null)}
      onApprove={(grant) => void store.run(id, () => api.approve(id, decision.hash, grant))}
      onDeny={() => void store.run(id, () => api.deny(id, decision.hash))}
      onEdit={(changes, hash) => store.run(id, () => api.edit(id, hash, changes)).then((settled) => settled?.ok === true)}
      onRetry={() => void store.run(id, () => api.retry(id))}
      onVerify={() => void store.run(id, () => api.verify(id))}
    />
  );
}
