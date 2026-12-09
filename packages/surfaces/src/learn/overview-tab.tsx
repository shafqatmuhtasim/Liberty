import { Button, Card, Meter, Ring, Tile, cn, toast } from "@liberty/ds";
import type { Instant, ItemId, SubskillId } from "@liberty/domain";
import { DESIRED_RETENTION, FIRE_MIN_CREDIT, claimSlot, deriveMastery, encompassCredit, instantMs } from "@liberty/domain";
import { CardsIcon, GraduationCapIcon, LightningIcon, PauseCircleIcon, RocketLaunchIcon, SealCheckIcon, StudentIcon, TargetIcon, TreeStructureIcon } from "@phosphor-icons/react";
import { useCommit } from "../shell/actions";
import { Tag } from "../shell/parts";
import { MetricGrid, MetricTile } from "../shell/workbench";
import type { Attempt, Slots, Track, TrackModel } from "./model";
import { PHASE_WORDS, SLOTS, STATE_LOOK, freeSlotOp, intoSlot, percent, plural, prereqsOf, weightWords } from "./model";

const WEEK_MS = 7 * 86_400_000;

function averagePercent(track: Track, attempts: readonly Attempt[], now: Instant): number {
  const graph = track.fields.graph;
  if (graph.subskills.length === 0) return 0;
  const mastery = deriveMastery(
    graph,
    attempts.filter((a) => a.fields.track === track.id),
    now,
  );
  return Math.round((graph.subskills.reduce((sum, s) => sum + (mastery.get(s.id)?.level ?? 0), 0) / (graph.subskills.length * 5)) * 100);
}

interface SlotsProps {
  readonly model: TrackModel;
  readonly tracks: readonly Track[];
  readonly slots: Slots | undefined;
  readonly attempts: readonly Attempt[];
  onFocus(id: ItemId<"skill_track">): void;
}

/** The two slots, as hardware: at most two tracks run at once. The track on screen can take a free slot, or swap in. */
function SlotStrip({ model, tracks, slots, attempts, onFocus }: SlotsProps) {
  const commit = useCommit();
  const active = model.track;
  const slotted = [slots?.fields.first, slots?.fields.second].filter((id) => id !== null && id !== undefined).length;
  const parked = tracks.length - slotted;

  const activate = () => {
    if (!slots) {
      void commit(`Activated ${active.fields.goal}`, intoSlot(undefined, active.id, "first"));
      return;
    }
    const op = claimSlot(slots, active.id);
    if (op === "full") toast("Both slots are full. Park or swap a track first.");
    else void commit(`Activated ${active.fields.goal}`, op);
  };

  return (
    <section aria-label="Active learning slots">
      <Card variant="well" padding="sm">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-1.5 @max-split/horizon:grid-cols-1">
          {SLOTS.map(({ name, label }) => {
            const id = name === "first" ? slots?.fields.first : slots?.fields.second;
            const track = tracks.find((each) => each.id === id);
            if (!track) {
              return (
                <div key={name} className="flex min-h-24 items-center gap-3 rounded-lg px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-caption font-medium text-ink-3">{label} · open</p>
                    <p className="mt-0.5 text-label text-ink-2">Available slot.</p>
                  </div>
                  {model.slot === null ? (
                    <Button variant="secondary" size="xs" icon={<RocketLaunchIcon />} onClick={activate}>
                      Activate
                    </Button>
                  ) : null}
                </div>
              );
            }
            const here = track.id === active.id;
            const pct = averagePercent(track, attempts, model.now);
            return (
              <div key={name} className="flex min-h-24 flex-col justify-center gap-2.5 rounded-lg bg-raised px-4 py-3 shadow-raised">
                <div className="flex items-center gap-2">
                  <span className="text-caption font-medium text-ink-3">{label}</span>
                  <span className="text-caption text-ink-3">· {PHASE_WORDS[track.fields.phase]}</span>
                  <span className="ms-auto flex items-center gap-1">
                    {here ? (
                      <Tag tone="accent">On screen</Tag>
                    ) : (
                      <Button variant="ghost" size="xs" onClick={() => onFocus(track.id)}>
                        Focus
                      </Button>
                    )}
                    {model.slot === null && !here ? (
                      <Button variant="ghost" size="xs" onClick={() => void commit(`Swapped ${active.fields.goal} into ${label}`, intoSlot(slots, active.id, name))}>
                        Swap in
                      </Button>
                    ) : null}
                    {slots ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        icon={<PauseCircleIcon />}
                        onClick={() => {
                          const op = freeSlotOp(slots, track.id);
                          if (op) void commit(`Parked ${track.fields.goal}`, op);
                        }}
                      >
                        Park
                      </Button>
                    ) : null}
                  </span>
                </div>
                <p className="truncate text-body-sm font-medium text-ink">{track.fields.goal}</p>
                <Meter label={`${track.fields.goal}: mastery`} value={pct} segments={24} size="sm" valueText={`${String(pct)}% mastered`} />
              </div>
            );
          })}
          <div className="flex min-w-36 flex-col justify-center gap-0.5 rounded-lg px-4 py-3 @max-split/horizon:min-w-0">
            <p className="text-title font-medium tracking-tight text-ink tabular-nums">
              {slotted}
              <span className="text-label text-ink-3"> / 2 active</span>
            </p>
            <p className="text-caption text-ink-3 tabular-nums">{plural(parked, "track")} parked</p>
          </div>
        </div>
      </Card>
    </section>
  );
}

/** The one rep that moves this track most right now, from the domain's own nextDrill, and why. */
function NextRep({ model, onStudy, onTree }: { model: TrackModel; onStudy: (id: SubskillId) => void; onTree: (id: SubskillId) => void }) {
  const plan = model.next;
  const fallback = model.queue.find((entry) => entry.why !== "holding");
  const target = plan?.target ?? fallback?.id ?? null;

  if (!target) {
    return (
      <Card padding="none">
        <div className="flex flex-wrap items-center gap-5 p-6">
          <SealCheckIcon size={28} weight="fill" aria-hidden="true" className="text-positive" />
          <div className="min-w-0 flex-1">
            <h2 className="text-body-lg font-medium text-ink">Nothing due</h2>
            <p className="mt-0.5 text-label text-ink-3">All subskills are above 90% recall.</p>
          </div>
        </div>
      </Card>
    );
  }

  const why = plan?.why ?? (fallback?.why === "fading" ? "fading" : "frontier");
  const name = model.nameOf(target);
  const level = model.levelOf(target);
  const recall = model.mastery.get(target)?.retrievability ?? null;
  const credit = [...encompassCredit(model.graph, target)].filter(([, c]) => c >= FIRE_MIN_CREDIT).toSorted((a, b) => b[1] - a[1]);
  const fading = credit.filter(([id]) => (model.mastery.get(id)?.retrievability ?? 1) < DESIRED_RETENTION);
  const prereqs = prereqsOf(model.graph, target);

  return (
    <section aria-label="Next best rep">
      <Card padding="none">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,18rem)] @max-split/horizon:grid-cols-1">
          <div className="flex flex-col gap-4 p-6">
            <p className="flex items-center gap-2 text-caption font-medium text-accent-text">
              <TargetIcon size={14} weight="bold" aria-hidden="true" />
              Next best rep
            </p>
            <div>
              <h2 className="text-title font-medium tracking-tight text-pretty text-ink">{name}</h2>
              <p className="mt-2 max-w-150 text-body text-pretty text-ink-2">
                {why === "frontier"
                  ? prereqs.length > 0
                    ? `Ready after ${prereqs.map((id) => model.nameOf(id)).join(" and ")}.`
                    : "Root subskill. Good place to start."
                  : `Recall dropped to ${percent(recall)}. Review now to hold it.`}
              </p>
            </div>
            {credit.length > 0 ? (
              <div className="flex flex-col gap-2">
                <p className="flex items-center gap-1.5 text-label text-ink-2">
                  <LightningIcon size={14} aria-hidden="true" className="text-accent-text" />
                  Unaided pass refreshes {plural(credit.length, "prerequisite")}
                  {fading.length > 0 ? <span className="text-attention-text"> ({fading.length} due)</span> : null}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {credit.map(([id, c]) => (
                    <Tag key={id} tone={fading.some(([f]) => f === id) ? "attention" : "plain"}>
                      {model.nameOf(id)} <span className="tabular-nums">{weightWords(c)}</span>
                    </Tag>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Button variant="primary" size="lg" icon={<StudentIcon />} onClick={() => onStudy(target)}>
                Start session
              </Button>
              <Button variant="ghost" size="lg" icon={<TreeStructureIcon />} onClick={() => onTree(target)}>
                View on tree
              </Button>
            </div>
          </div>
          <div className="flex flex-col justify-center gap-4 border-s border-line bg-sunken p-6 @max-split/horizon:border-s-0 @max-split/horizon:border-t">
            <div className="flex items-center gap-3.5">
              <Ring value={level * 20} size="lg" label={`${name}: level ${String(level)} of 5`} />
              <div>
                <p className="text-title-sm font-medium text-ink tabular-nums">Level {level}</p>
                <p className="text-caption text-ink-3">of 5 · {STATE_LOOK[model.stateOf(target)].label}</p>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-label">
              <div>
                <dt className="text-caption text-ink-3">Recall</dt>
                <dd className="font-medium text-ink tabular-nums">{percent(recall)}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-3">Reps</dt>
                <dd className="font-medium text-ink tabular-nums">{model.attemptsOn(target).length}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-3">Why now</dt>
                <dd className="font-medium text-ink">{why === "frontier" ? "Frontier" : "Fading"}</dd>
              </div>
              <div>
                <dt className="text-caption text-ink-3">Free refresh</dt>
                <dd className="font-medium text-ink tabular-nums">{credit.length}</dd>
              </div>
            </dl>
          </div>
        </div>
      </Card>
    </section>
  );
}

/** Every subskill as a cell: its ring, where it stands, its reps and what it builds on. One press to drill it. */
function MasteryMatrix({ model, onStudy }: { model: TrackModel; onStudy: (id: SubskillId) => void }) {
  return (
    <section aria-label="Subskills" className="flex flex-col gap-3">
      <div className="mx-0.5 flex items-end justify-between gap-4">
        <h2 className="text-body-lg font-medium tracking-tight text-ink">Subskills</h2>
        <p className="text-label text-ink-3 tabular-nums">
          {model.held} of {model.graph.subskills.length} held
        </p>
      </div>
      <ul className="grid grid-cols-3 gap-3 @max-split/horizon:grid-cols-2 @max-room-narrow/horizon:grid-cols-1">
        {model.graph.subskills.map((s) => {
          const state = model.stateOf(s.id);
          const level = model.levelOf(s.id);
          const recall = model.mastery.get(s.id)?.retrievability ?? null;
          const prereqs = prereqsOf(model.graph, s.id);
          const reps = model.attemptsOn(s.id).length;
          return (
            <li key={s.id} className="min-w-0">
              <Tile aria-label={`Drill ${s.name}: ${STATE_LOOK[state].label}, level ${String(level)} of 5`} onClick={() => onStudy(s.id)} className="h-full">
                <span className={cn("flex h-full flex-col gap-3", state === "locked" && "opacity-70")}>
                  <span className="flex items-start gap-3">
                    <Ring value={level * 20} size="lg" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-body-sm font-medium text-pretty text-ink">{s.name}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Tag tone={STATE_LOOK[state].tone}>{STATE_LOOK[state].label}</Tag>
                        <span className="text-caption font-medium text-ink-2 tabular-nums">Level {level}</span>
                      </span>
                    </span>
                  </span>
                  <span className="mt-auto flex items-center gap-3 border-t border-line pt-2.5 text-caption text-ink-3 tabular-nums">
                    <span>{plural(reps, "rep")}</span>
                    <span>Recall {percent(recall)}</span>
                    <span className="ms-auto min-w-0 truncate">{prereqs.length > 0 ? `After ${prereqs.map((id) => model.nameOf(id)).join(", ")}` : "Root"}</span>
                  </span>
                </span>
              </Tile>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export interface LearnOverviewProps extends SlotsProps {
  onStudy(id: SubskillId): void;
  onTree(id: SubskillId): void;
}

/** A track at a glance: the slots, four readings, the next best rep, and every subskill's standing. */
export function OverviewTab({ model, tracks, slots, attempts, onFocus, onStudy, onTree }: LearnOverviewProps) {
  const weekAgo = instantMs(model.now) - WEEK_MS;
  const week = model.attempts.filter((a) => instantMs(a.fields.at) >= weekAgo).length;
  const unaided = model.attempts.length === 0 ? 0 : Math.round((model.attempts.filter((a) => a.fields.help === "unaided").length / model.attempts.length) * 100);
  const required = model.conditions.filter((c) => c.required);
  const met = required.filter((c) => c.have >= c.need).length;
  const firstMissing = model.gate.ready ? null : model.gate.missing[0];

  return (
    <div className="flex flex-col gap-6">
      <SlotStrip model={model} tracks={tracks} slots={slots} attempts={attempts} onFocus={onFocus} />
      <MetricGrid>
        <MetricTile
          label="Mastery"
          value={model.overall}
          unit="%"
          tone={model.overall >= 60 ? "positive" : "plain"}
          icon={<GraduationCapIcon size={14} />}
          caption={`${String(model.held)} of ${String(model.graph.subskills.length)} held`}
        />
        <MetricTile label="Ready" value={model.frontier.size} tone={model.frontier.size > 0 ? "accent" : "plain"} icon={<TargetIcon size={14} />} caption="Frontier subskills" />
        <MetricTile label="Reps" value={model.attempts.length} icon={<CardsIcon size={14} />} caption={`${String(week)} this week · ${String(unaided)}% unaided`} />
        <MetricTile
          label="Gate"
          value={model.gate.ready ? "Open" : met}
          unit={model.gate.ready ? undefined : `of ${String(required.length)}`}
          tone={model.gate.ready ? "positive" : "plain"}
          icon={<SealCheckIcon size={14} />}
          caption={firstMissing ? `Next: ${firstMissing}` : "Ready"}
        />
      </MetricGrid>
      <NextRep model={model} onStudy={onStudy} onTree={onTree} />
      <MasteryMatrix model={model} onStudy={onStudy} />
    </div>
  );
}
