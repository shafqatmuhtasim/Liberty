import { useItem, useItems } from "@liberty/client";
import { Button, ScoreMeter, cn } from "@liberty/ds";
import { deriveMastery, frontier, instantFromMs, instantMs } from "@liberty/domain";
import type { Item, ItemId, SubskillId } from "@liberty/domain";
import { useShell } from "./context";
import { useSplit } from "./split-context";
import { useNow } from "./time";

const PHASE_WORDS: Readonly<Record<Item<"skill_track">["fields"]["phase"], string>> = {
  diagnosing: "Diagnosing",
  learning: "Learning",
  assessing: "Assessing",
  complete: "Complete",
  parked: "Parked",
};

const drillWords = (topic: string, goal: string) => `Drill me on ${topic} for my “${goal}” track for 10 minutes. One sharp question at a time.`;

/** A learning track beside the chat: what is held now, what is ready next, and a short drill one press away. */
export function SplitTrack({ id, subskillId }: { readonly id: ItemId<"skill_track">; readonly subskillId?: SubskillId | undefined }) {
  const track = useItem(id);
  const attempts = useItems("attempt");
  const tick = useNow(60_000);
  const { ask } = useShell();
  const { closeAllSplitTabs } = useSplit();

  if (!track || track.lifecycle !== "live") return <p className="p-5 text-label text-ink-3">This track is no longer here.</p>;
  const mine = attempts.filter((a) => a.fields.track === track.id);
  const latest = mine.reduce((most, a) => Math.max(most, instantMs(a.fields.at)), 0);
  const { graph } = track.fields;
  const { subskills } = graph;
  const mastery = deriveMastery(graph, mine, instantFromMs(Math.max(tick, latest)));
  const edge = new Set(frontier(graph, mastery));
  const levelOf = (topic: SubskillId) => mastery.get(topic)?.level ?? 0;
  const recallOf = (topic: SubskillId) => mastery.get(topic)?.retrievability ?? null;
  const held = subskills.filter((s) => levelOf(s.id) >= 3).length;
  const overall = subskills.length === 0 ? 0 : Math.round((subskills.reduce((sum, s) => sum + levelOf(s.id), 0) / (subskills.length * 5)) * 100);
  const ready = subskills.filter((s) => edge.has(s.id));
  // The topic asked for, else the next one to learn, else the one fading fastest.
  const picked =
    subskills.find((s) => s.id === subskillId) ?? ready[0] ?? subskills.toSorted((a, b) => (recallOf(a.id) ?? 1) - (recallOf(b.id) ?? 1))[0] ?? null;

  return (
    <div className="flex min-w-0 flex-col gap-7 p-5">
      <header className="flex min-w-0 flex-col gap-1">
        <h2 className="text-title wrap-break-word text-ink">{track.fields.goal}</h2>
        <p className="text-label text-ink-3 tabular-nums">
          {`${PHASE_WORDS[track.fields.phase]} · ${String(overall)}% mastery · ${String(held)} of ${String(subskills.length)} held`}
        </p>
      </header>
      {picked === null ? null : (
        <div className="flex flex-col items-start gap-1.5">
          <Button
            variant="primary"
            onClick={() => {
              ask(drillWords(picked.name, track.fields.goal));
              // On a phone the panel covers the chat the drill happens in.
              if (window.matchMedia("(width < 47.5625rem)").matches) closeAllSplitTabs();
            }}
          >
            Start 10 minutes
          </Button>
          <p className="text-caption wrap-break-word text-ink-3">{`On ${picked.name}`}</p>
        </div>
      )}
      {ready.length === 0 ? null : (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-group text-ink-3">Ready to learn</h3>
          <ul className="flex flex-col gap-1">
            {ready.map((s) => (
              <li key={s.id} className="text-body-sm wrap-break-word text-ink">
                {s.name}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="flex flex-col gap-1.5">
        <h3 className="text-group text-ink-3">Topics</h3>
        {subskills.length === 0 ? <p className="text-label text-ink-3">No topics yet.</p> : null}
        <ul className="flex flex-col">
          {subskills.map((s) => {
            const recall = recallOf(s.id);
            return (
              <li key={s.id} aria-current={s.id === subskillId ? "true" : undefined} className={cn("flex min-w-0 items-center gap-3 rounded-row px-2.5 py-2", s.id === subskillId && "bg-sunken")}>
                <div className="min-w-0 flex-1">
                  <p className="text-body-sm wrap-break-word text-ink">{s.name}</p>
                  <p className="text-caption text-ink-3 tabular-nums">{`Level ${String(levelOf(s.id))} of 5`}</p>
                </div>
                <ScoreMeter value={recall === null ? null : recall * 100} label={`Recall for ${s.name}`} />
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
