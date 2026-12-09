import { useLiberty } from "@liberty/client";
import { Button, toast } from "@liberty/ds";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { Signal } from "../shell/signals";
import { SignalCard } from "../shell/signals";
import { DecisionLog } from "./decisions";
import type { Curiosity, Decision, Person, Space } from "./model";
import { plural } from "./model";
import { Panel } from "./parts";
import { LinksPanel, PeoplePanel } from "./people";

function SignalsPanel({ space, signals }: { space: Space; signals: readonly Signal[] }) {
  const store = useLiberty();
  const [syncing, setSyncing] = useState(false);
  const urgent = signals.filter((signal) => signal.urgency === "now").length;

  const sync = () => {
    setSyncing(true);
    store
      .syncMirror()
      .then(({ synced }) => {
        toast(synced === 0 ? "Connectors are up to date." : `${plural(synced, "new signal")} synced.`);
      })
      .catch(() => {
        toast("The connectors didn’t answer. Try again in a moment.");
      })
      .finally(() => {
        setSyncing(false);
      });
  };

  return (
    <Panel
      title="Signals"
      count={signals.length}
      bare
      {...(urgent > 0 ? { note: `${String(urgent)} urgent` } : {})}
      actions={
        <Button variant="ghost" size="xs" icon={<ArrowsClockwiseIcon />} loading={syncing} onClick={sync}>
          Sync
        </Button>
      }
    >
      {signals.length > 0 ? (
        <ul aria-label={`Signals in ${space.fields.name}`} className="flex flex-col gap-3">
          {signals.map((signal) => (
            <li key={signal.id} className="min-w-0">
              <SignalCard card={signal} inSpace />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-lg px-4.5 py-5 text-label text-ink-3 shadow-edge">Nothing routed here. Signals stay read-only; Liber reads only what you pull in.</p>
      )}
    </Panel>
  );
}

export interface DetailsTabProps {
  readonly space: Space;
  readonly decisions: readonly Decision[];
  readonly signals: readonly Signal[];
  readonly people: readonly Person[];
  readonly links: readonly Curiosity[];
}

/** Everything around the work, on one page: the calls made, what came in, and who and what it runs through. */
export function DetailsTab({ space, decisions, signals, people, links }: DetailsTabProps) {
  return (
    <div className="grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] items-start gap-x-10 gap-y-10 @max-split/horizon:grid-cols-1">
      <div className="flex min-w-0 flex-col gap-10">
        <DecisionLog space={space} decisions={decisions} />
        <SignalsPanel space={space} signals={signals} />
      </div>
      <div className="flex min-w-0 flex-col gap-10">
        <PeoplePanel space={space} people={people} />
        <LinksPanel space={space} links={links} />
      </div>
    </div>
  );
}
