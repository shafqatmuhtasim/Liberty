import type { AnyOp, DrillPlan, Instant, Item, ItemId, ItemReader, KindName, Mastery, SkillGraph, SpaceId, SubskillId } from "@liberty/domain";
import {
  DESIRED_RETENTION,
  FIRE_MIN_CREDIT,
  assessmentGate,
  create,
  deriveMastery,
  edit,
  encompassCredit,
  frontier,
  instantMs,
  nextDrill,
  prerequisitesOf,
} from "@liberty/domain";
import type { TagTone } from "../shell/parts";

export type Track = Item<"skill_track">;
export type Slots = Item<"learn_slots">;
export type Attempt = Item<"attempt">;
export type AttemptFields = Attempt["fields"];
export type Grade = AttemptFields["grade"];
export type Mode = AttemptFields["mode"];
export type Help = AttemptFields["help"];
export type Phase = Track["fields"]["phase"];
export type SlotName = "first" | "second";

const DAY_MS = 86_400_000;

export const SLOTS: readonly { readonly name: SlotName; readonly label: string }[] = [
  { name: "first", label: "Slot 1" },
  { name: "second", label: "Slot 2" },
];

export const PHASE_WORDS: Readonly<Record<Phase, string>> = {
  diagnosing: "Diagnosing",
  learning: "Learning",
  assessing: "Assessing",
  complete: "Complete",
  parked: "Parked",
};

export const GRADES: readonly { readonly value: Grade; readonly label: string; readonly key: string; readonly line: string }[] = [
  { value: "again", label: "Again", key: "1", line: "Couldn’t recall it" },
  { value: "hard", label: "Hard", key: "2", line: "Got there, with effort" },
  { value: "good", label: "Good", key: "3", line: "Recalled it cleanly" },
  { value: "easy", label: "Easy", key: "4", line: "Effortless, could teach it" },
];

export const GRADE_WORDS: Readonly<Record<Grade, string>> = { again: "Again", hard: "Hard", good: "Good", easy: "Easy" };

export const MODE_WORDS: Readonly<Record<Mode, string>> = {
  diagnostic: "Diagnostic",
  teach_back_text: "Teach-back",
  teach_back_voice: "Teach-back (voice)",
  applied: "Applied",
  integrative_final: "Integrative final",
  real_world_rep: "Real-world rep",
};

export const HELP_WORDS: Readonly<Record<Help, string>> = { unaided: "Unaided", hinted: "Hinted", after_reveal: "After reveal" };

/** Where a subskill stands, in the words the academy uses. */
export type NodeState = "mastered" | "fading" | "progress" | "frontier" | "locked";

export const STATE_LOOK: Readonly<Record<NodeState, { readonly label: string; readonly tone: TagTone; readonly line: string }>> = {
  mastered: { label: "Mastered", tone: "plain", line: "Held at level 3 or above, recall above 90%" },
  fading: { label: "Review due", tone: "attention", line: "Held, but recall has slipped under 90%" },
  progress: { label: "In progress", tone: "accent", line: "On the frontier, partly built" },
  frontier: { label: "Frontier", tone: "accent", line: "Every prerequisite held: ready to learn" },
  locked: { label: "Locked", tone: "plain", line: "Waiting on a prerequisite" },
};

export interface QueueEntry {
  readonly id: SubskillId;
  readonly why: "frontier" | "fading" | "holding";
  /** The same weighing the domain's nextDrill uses: frontier progress plus fading ancestors refreshed. */
  readonly score: number;
  readonly retention: number | null;
  readonly last: Attempt | undefined;
  readonly daysSince: number | null;
  /** Ancestors a pass here refreshes for free, with their credit, strongest first. */
  readonly refreshes: readonly { readonly id: SubskillId; readonly credit: number }[];
}

export interface GateCondition {
  readonly id: "coverage" | "unaided" | "final" | "real_world" | "edge";
  readonly label: string;
  readonly line: string;
  readonly have: number;
  readonly need: number;
  /** Part of the domain's gate, or a mark beyond it. */
  readonly required: boolean;
}

export interface TrackModel {
  readonly track: Track;
  readonly graph: SkillGraph;
  /** Every live attempt on this track. */
  readonly attempts: readonly Attempt[];
  readonly mastery: Mastery;
  readonly frontier: ReadonlySet<SubskillId>;
  readonly gate: ReturnType<typeof assessmentGate>;
  readonly conditions: readonly GateCondition[];
  /** Average level across the graph, as a percentage of level 5. */
  readonly overall: number;
  readonly held: number;
  /** The next best rep, from the domain's own nextDrill. */
  readonly next: DrillPlan | null;
  /** Subskills worth a rep now, best first, then the ones holding. */
  readonly queue: readonly QueueEntry[];
  readonly due: number;
  readonly slot: SlotName | null;
  readonly now: Instant;
  stateOf(id: SubskillId): NodeState;
  nameOf(id: SubskillId): string;
  levelOf(id: SubskillId): number;
  attemptsOn(id: SubskillId): readonly Attempt[];
  dependentsOf(id: SubskillId): readonly SubskillId[];
}

const passed = (a: AttemptFields) => a.grade !== "again";

/**
 * A reader that sees one track in the first slot and nothing in the second, so the domain's nextDrill picks the
 * best rep inside the track on screen, whichever slot it lives in.
 */
function focusReader(read: ItemReader, track: Track, slots: Slots | undefined): ItemReader {
  const focus = { ...(slots ?? { id: "focus", kind: "learn_slots", spaceId: null, version: 0, body: "", labels: {}, needsReview: false }), lifecycle: "live", fields: { first: track.id, second: null } } as unknown as Slots;
  return {
    get<K extends KindName>(id: ItemId<K>): Item<K> | undefined {
      return read.get(id);
    },
    list<K extends KindName>(kind: K, spaceId?: SpaceId): readonly Item<K>[] {
      return kind === "learn_slots" ? ([focus] as unknown as readonly Item<K>[]) : read.list(kind, spaceId);
    },
  };
}

/** Everything the academy reads about one track, folded from its attempts. Mastery is never stored: it is derived here. */
export function buildTrackModel(read: ItemReader, track: Track, allAttempts: readonly Attempt[], slots: Slots | undefined, now: Instant): TrackModel {
  const graph = track.fields.graph;
  const attempts = allAttempts.filter((a) => a.fields.track === track.id);
  const mastery = deriveMastery(graph, attempts, now);
  const edge = new Set(frontier(graph, mastery));
  const gate = assessmentGate(graph, mastery, attempts);
  const names = new Map(graph.subskills.map((s) => [s.id, s.name]));
  const levelOf = (id: SubskillId) => mastery.get(id)?.level ?? 0;
  const recallOf = (id: SubskillId) => mastery.get(id)?.retrievability ?? null;
  const n = graph.subskills.length;

  const stateOf = (id: SubskillId): NodeState => {
    const level = levelOf(id);
    if (edge.has(id)) return level > 0 ? "progress" : "frontier";
    if (level < 3) return "locked";
    return (recallOf(id) ?? 1) < DESIRED_RETENTION ? "fading" : "mastered";
  };

  const byNewest = (a: Attempt, b: Attempt) => instantMs(b.fields.at) - instantMs(a.fields.at) || (a.id < b.id ? 1 : -1);
  const attemptsOn = (id: SubskillId) => attempts.filter((a) => a.fields.subskill === id).toSorted(byNewest);
  const nowMs = instantMs(now);

  const queue: QueueEntry[] = graph.subskills.flatMap((s): QueueEntry[] => {
    const level = levelOf(s.id);
    const retention = recallOf(s.id);
    const onFrontier = edge.has(s.id);
    const fading = level >= 3 && (retention ?? 1) < DESIRED_RETENTION;
    const holding = level >= 3 && !fading;
    if (!onFrontier && !fading && !holding) return [];
    const refreshes = [...encompassCredit(graph, s.id)]
      .filter(([, credit]) => credit >= FIRE_MIN_CREDIT)
      .map(([id, credit]) => ({ id, credit }))
      .toSorted((a, b) => b.credit - a.credit);
    const weight = refreshes.reduce((sum, r) => {
      const rr = recallOf(r.id);
      return rr !== null && rr < DESIRED_RETENTION ? sum + r.credit * (1 - rr) : sum;
    }, 0);
    const last = attemptsOn(s.id)[0];
    return [
      {
        id: s.id,
        why: onFrontier ? "frontier" : fading ? "fading" : "holding",
        score: (onFrontier ? 1 : 1 - (retention ?? 1)) + weight,
        retention,
        last,
        daysSince: last ? Math.max(0, Math.floor((nowMs - instantMs(last.fields.at)) / DAY_MS)) : null,
        refreshes,
      },
    ];
  });
  const rank = { frontier: 0, fading: 0, holding: 1 } as const;
  const sortedQueue = queue.toSorted((a, b) => rank[a.why] - rank[b.why] || b.score - a.score || (a.retention ?? 1) - (b.retention ?? 1));

  const held = graph.subskills.filter((s) => levelOf(s.id) >= 3).length;
  const unaided = graph.subskills.filter((s) => attempts.some((a) => a.fields.subskill === s.id && passed(a.fields) && a.fields.help === "unaided")).length;
  const edgeHeld = graph.subskills.filter((s) => levelOf(s.id) >= 5).length;
  const final = attempts.some((a) => a.fields.mode === "integrative_final" && passed(a.fields) && a.fields.help !== "after_reveal");
  const realWorld = attempts.some((a) => a.fields.mode === "real_world_rep");

  const conditions: GateCondition[] = [
    { id: "coverage", label: "Frontier coverage", line: "Every subskill held at level 3 or above", have: held, need: n, required: true },
    { id: "final", label: "Integrative final", line: "One unaided pass on a final that ties the graph together", have: final ? 1 : 0, need: 1, required: true },
    { id: "real_world", label: "Real-world rep", line: "At least one rep on real work you shipped", have: realWorld ? 1 : 0, need: 1, required: true },
    { id: "unaided", label: "Unaided proof", line: "A pass without hints on each subskill", have: unaided, need: n, required: false },
    { id: "edge", label: "Edge-case mastery", line: "Level 5: an edge case, unaided, a week after the last pass", have: edgeHeld, need: n, required: false },
  ];

  const next = nextDrill(focusReader(read, track, slots), now);
  const slot: SlotName | null = slots?.fields.first === track.id ? "first" : slots?.fields.second === track.id ? "second" : null;
  const overall = n === 0 ? 0 : Math.round((graph.subskills.reduce((sum, s) => sum + levelOf(s.id), 0) / (n * 5)) * 100);

  return {
    track,
    graph,
    attempts,
    mastery,
    frontier: edge,
    gate,
    conditions,
    overall,
    held,
    next,
    queue: sortedQueue,
    due: sortedQueue.filter((entry) => entry.why !== "holding").length,
    slot,
    now,
    stateOf,
    nameOf: (id) => names.get(id) ?? id,
    levelOf,
    attemptsOn,
    dependentsOf: (id) => graph.edges.filter((e) => e.from === id).map((e) => e.to),
  };
}

export const prereqsOf = prerequisitesOf;

/** The op that puts `track` into `slot`, making the singleton if there is none yet. Moving between slots frees the old one. */
export function intoSlot(slots: Slots | undefined, track: ItemId<"skill_track">, slot: SlotName): AnyOp {
  if (!slots) return create("learn_slots", null, slot === "first" ? { first: track, second: null } : { first: null, second: track });
  const other = slot === "first" ? slots.fields.second : slots.fields.first;
  const clear = other === track ? (slot === "first" ? { second: null } : { first: null }) : {};
  return edit(slots, slot === "first" ? { first: track, ...clear } : { second: track, ...clear });
}

/** Frees the slot a track is in. */
export function freeSlotOp(slots: Slots, track: ItemId<"skill_track">): AnyOp | null {
  if (slots.fields.first === track) return edit(slots, { first: null });
  if (slots.fields.second === track) return edit(slots, { second: null });
  return null;
}

/** “0.6×”: how much of a prerequisite a pass on the dependent exercises. */
export const weightWords = (encompass: number): string => `${String(Math.round(encompass * 100) / 100)}×`;

export const percent = (value: number | null | undefined): string => (value === null || value === undefined ? "—" : `${String(Math.round(value * 100))}%`);

export const plural = (count: number, one: string, many = `${one}s`) => `${String(count)} ${count === 1 ? one : many}`;

export function wordCount(text: string): number {
  return text.trim().match(/\S+/g)?.length ?? 0;
}

export function ago(days: number | null): string {
  if (days === null) return "Never drilled";
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${String(days)} days ago`;
}

/** Feynman notes are plain notes titled `Feynman Note · <track> · <subskill>`, so any device and Liber can find them. */
export const FEYNMAN_PREFIX = "Feynman Note";

export const feynmanTitle = (track: ItemId<"skill_track">, subskill: SubskillId) => `${FEYNMAN_PREFIX} · ${track} · ${subskill}`;

export function feynmanOf(title: string): { readonly track: string; readonly subskill: string } | null {
  const parts = title.split(" · ");
  if (parts.length !== 3 || parts[0] !== FEYNMAN_PREFIX) return null;
  return { track: parts[1] ?? "", subskill: parts[2] ?? "" };
}

/** Capstone proofs are tasks titled `Proof · <goal> · <challenge>`. */
export const proofPrefix = (goal: string) => `Proof · ${goal} · `;

/** Study resources are curiosities tagged in their body with the track they serve. */
export const resourceTag = (track: ItemId<"skill_track">) => `learn:${track}`;
