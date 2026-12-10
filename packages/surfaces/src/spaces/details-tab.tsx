import { useLiberty } from "@liberty/client";
import { Button, Field, RefreshIcon, SpaceMark, toast } from "@liberty/ds";
import type { SpaceIconName } from "@liberty/ds";
import { edit } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { SpaceLookPicker } from "../shell/space-identity";
import { spaceHue, spaceIcon } from "../shell/space-look";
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
        <Button variant="ghost" size="xs" icon={<RefreshIcon />} loading={syncing} onClick={sync}>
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
        <p className="ps-0.5 text-label text-pretty text-ink-3">Nothing routed here. Signals stay read-only, and Liber reads only what you pull in.</p>
      )}
    </Panel>
  );
}

/** What the space is called and what it wears in every list: its name, its letter or icon, and its colour. */
function IdentityPanel({ space }: { space: Space }) {
  const commit = useCommit();
  const [name, setName] = useState<string | null>(null);
  const shown = name ?? space.fields.name;
  const icon = spaceIcon(space) ?? null;
  const called = shown.trim();

  const rename = () => {
    if (name === null) return;
    setName(null);
    if (!called || called === space.fields.name) return;
    void commit(`Renamed to ${called}`, edit(space, { name: called }));
  };

  return (
    <Panel title="Identity">
      <div className="flex flex-col gap-4 p-4.5">
        <form
          aria-label="Rename space"
          className="flex items-center gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            rename();
          }}
        >
          <SpaceMark name={called || space.fields.name} {...(icon === null ? {} : { icon })} hue={spaceHue(space)} size="md" />
          <Field
            label="Space name"
            autoComplete="off"
            value={shown}
            onChange={(event) => {
              setName(event.target.value);
            }}
            onBlur={rename}
            className="min-w-0 flex-1"
          />
        </form>
        <SpaceLookPicker
          name={called || space.fields.name}
          icon={icon}
          hue={space.fields.accentHue}
          onIconChange={(next: SpaceIconName | null) => {
            if (next !== icon) void commit(next === null ? "Mark is the first letter" : "Mark changed", edit(space, { icon: next }));
          }}
          onHueChange={(hue) => {
            if (hue !== space.fields.accentHue) void commit("Colour changed", edit(space, { accentHue: hue }));
          }}
        />
      </div>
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
        <IdentityPanel space={space} />
        <PeoplePanel space={space} people={people} />
        <LinksPanel space={space} links={links} />
      </div>
    </div>
  );
}
