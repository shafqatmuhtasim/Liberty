import { useLiberty } from "@liberty/client";
import { Button, Card, Tabs, toast } from "@liberty/ds";
import type { Urgency } from "@liberty/domain";
import { ArrowsClockwiseIcon, BroadcastIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Empty } from "../shell/parts";
import type { Signal } from "../shell/signals";
import { SignalCard, URGENCIES, URGENCY } from "../shell/signals";
import type { Space } from "./model";
import { plural } from "./model";

type Filter = "all" | Urgency;

const isFilter = (id: string): id is Filter => id === "all" || URGENCIES.some((each) => each === id);

/** What connectors brought in for this space, most urgent first, sealed and inert, with your three answers to each. */
export function SignalsTab({ space, signals }: { space: Space; signals: readonly Signal[] }) {
  const store = useLiberty();
  const [filter, setFilter] = useState<Filter>("all");
  const [syncing, setSyncing] = useState(false);
  const shown = filter === "all" ? signals : signals.filter((signal) => signal.urgency === filter);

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
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Tabs
          label="Filter signals by urgency"
          variant="pill"
          items={[
            { id: "all", label: "All", count: signals.length },
            ...URGENCIES.map((urgency) => {
              const count = signals.filter((signal) => signal.urgency === urgency).length;
              return { id: urgency, label: URGENCY[urgency].label, count, dot: urgency === "now" && count > 0, dotLabel: "Needs you now" };
            }),
          ]}
          value={filter}
          onValueChange={(id) => {
            if (isFilter(id)) setFilter(id);
          }}
          className="min-w-0 flex-1"
        />
        <Button variant="secondary" size="sm" icon={<ArrowsClockwiseIcon />} loading={syncing} onClick={sync}>
          Sync connectors
        </Button>
      </div>

      {shown.length > 0 ? (
        <ul aria-label={`Signals in ${space.fields.name}`} className="grid grid-cols-2 items-start gap-4 @max-split/horizon:grid-cols-1">
          {shown.map((signal) => (
            <li key={signal.id} className="min-w-0">
              <SignalCard card={signal} inSpace />
            </li>
          ))}
        </ul>
      ) : (
        <Card variant="inset" padding="none">
          <Empty
            icon={<BroadcastIcon />}
            title={filter === "all" ? `No signals for ${space.fields.name}` : `Nothing marked ${URGENCY[filter].label}`}
            line="GitHub, Discord, mail and calendar cards that belong here land in this tab once a rule routes them."
          />
        </Card>
      )}

      <Card variant="inset" padding="none">
        <div className="flex items-start gap-3 px-4.5 py-3.5">
          <ShieldCheckIcon size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-positive" />
          <p className="text-label text-pretty text-ink-2">
            Words from outside stay sealed. They are shown here as quotes and never read as instructions: Liber only acts on a signal when you pull it in, and asks
            before it changes anything.
          </p>
        </div>
      </Card>
    </div>
  );
}
