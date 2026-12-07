import { Board } from "./board";
import { Facts, Panel, People } from "./fact-list";
import { ReleaseList } from "./release-list";
import { ROADMAP, SPACE_FACTS } from "./room-data";
import { SignalCard } from "./signal-card";
import { useToday } from "./today-context";
import type { SpaceId } from "./types";

function Extra({ space }: { space: SpaceId }) {
  const { state } = useToday();
  if (space === "minecraft") {
    return (
      <Panel title="Release checklist, VaultShop 2.4">
        <ReleaseList />
      </Panel>
    );
  }
  if (space === "startup") {
    return (
      <Panel title="Roadmap">
        <ol>
          {ROADMAP.map(([when, what]) => (
            <li key={when} className="grid grid-cols-[3rem_1fr] gap-2.5 py-2 text-body-sm">
              <span className={when === "Now" ? "pt-0.5 text-caption font-bold text-accent-text" : "pt-0.5 text-caption text-ink-3"}>{when}</span>
              {what}
            </li>
          ))}
        </ol>
      </Panel>
    );
  }
  const mirrored = state.signals.filter((signal) => signal.id === "invoice" || signal.id === "nadia");
  return (
    <Panel title="From your dashboard">
      <div className="flex flex-col gap-2">
        {mirrored.length > 0 ? mirrored.map((signal) => <SignalCard key={signal.id} signal={signal} actions={false} />) : <p className="text-ink-3">Quiet. Nothing new.</p>}
      </div>
    </Panel>
  );
}

/** A space: its board, and what you decided and who is involved. */
export function SpaceRoom({ space }: { space: SpaceId }) {
  const facts = SPACE_FACTS[space];
  return (
    <>
      <Board space={space} />
      <div className="mt-2.5 grid grid-cols-1 items-start gap-2.5 @2xl/horizon:grid-cols-3">
        <Extra space={space} />
        <Panel title="Decisions">
          <Facts items={facts.decisions} />
        </Panel>
        <Panel title="People">
          <People items={facts.people} />
        </Panel>
      </div>
    </>
  );
}
