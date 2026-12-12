import type { StreamRef } from "@liberty/domain";
import { useEffect, useSyncExternalStore } from "react";
import { DecisionPart } from "./decision-part";
import { useDecisionStore } from "./decision-runtime";
import { streamRefOf } from "./order";

/**
 * Requests made from this conversation that no message on screen is showing, such as one from a reply that was cut
 * off. `renderedIds` are the ones a message already draws.
 */
export function DecisionFeed({ stream, renderedIds }: { readonly stream: StreamRef; readonly renderedIds: ReadonlySet<string> }) {
  const store = useDecisionStore();
  const snapshot = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  useEffect(() => store.watchFeed(), [store]);
  const mine = streamRefOf(stream);
  const here = snapshot.feed.filter((id) => !renderedIds.has(id) && snapshot.byId.get(id)?.origin.ref === mine);
  if (here.length === 0) return null;
  return (
    <ul aria-label="Waiting for your approval" className="flex flex-col gap-3">
      {here.map((id) => (
        <li key={id}>
          <DecisionPart id={id} />
        </li>
      ))}
    </ul>
  );
}
