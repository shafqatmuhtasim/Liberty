import type { Brand, DrillId, Instant, ItemId, NonEmpty, SubskillId } from './ids';
import { compareInstantThenId, DAY_MS, instantFromMs, instantMs, isNonEmpty } from './ids';
import type { Item, ItemReader } from './kinds';
import type { AnyOp } from './commands';
import { edit } from './commands';
import type { SkillGraph } from './skill-graph';
import { encompassCredit, prerequisitesOf } from './skill-graph';

export type Level = 0 | 1 | 2 | 3 | 4 | 5;
export interface Memory {
  readonly stability: number;
  readonly difficulty: number;
  readonly lastReview: Instant;
}
export interface SubskillMastery {
  readonly level: Level;
  readonly memory: Memory | null;
  readonly retrievability: number | null;
}
export type Mastery = ReadonlyMap<SubskillId, SubskillMastery>;

type Attempt = Item<'attempt'>;
type AttemptFields = Attempt['fields'];
export type Grade = AttemptFields['grade'];

/** FSRS-5 default parameters. */
const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698,
  0.2315, 2.9898, 0.51655, 0.6621,
] as const;
const DECAY = -0.5;
/** Chosen so that retrievability is exactly 0.9 when elapsed days equal stability. */
const FACTOR = 19 / 81;
const MIN_STABILITY = 0.01;
const GRADE_VALUE = { again: 1, hard: 2, good: 3, easy: 4 } as const satisfies Record<Grade, number>;
const INITIAL_STABILITY = { again: W[0], hard: W[1], good: W[2], easy: W[3] } as const satisfies Record<Grade, number>;

export const DESIRED_RETENTION = 0.9;
/** Below this, implicit credit is noise and is dropped. */
export const FIRE_MIN_CREDIT = 0.05;
const EDGE_CASE_GAP_MS = 7 * DAY_MS;
const APPLIED_MODES: ReadonlySet<AttemptFields['mode']> = new Set(['applied', 'integrative_final', 'real_world_rep']);

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const initialDifficulty = (g: number) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);

export function retrievability(m: Memory, at: Instant): number {
  const days = Math.max(0, (instantMs(at) - instantMs(m.lastReview)) / DAY_MS);
  return (1 + (FACTOR * days) / m.stability) ** DECAY;
}

export function fsrsReview(m: Memory | null, grade: Grade, at: Instant): Memory {
  const g = GRADE_VALUE[grade];
  if (m === null) return { stability: INITIAL_STABILITY[grade], difficulty: initialDifficulty(g), lastReview: at };
  const r = retrievability(m, at);
  const d = m.difficulty;
  const damped = d - (W[6] * (g - 3) * (10 - d)) / 9;
  const difficulty = clamp(W[7] * initialDifficulty(4) + (1 - W[7]) * damped, 1, 10);
  const stability =
    g === 1
      ? Math.min(m.stability, W[11] * d ** -W[12] * ((m.stability + 1) ** W[13] - 1) * Math.exp(W[14] * (1 - r)))
      : m.stability *
        (1 +
          Math.exp(W[8]) * (11 - d) * m.stability ** -W[9] * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
  return { stability: Math.max(MIN_STABILITY, stability), difficulty, lastReview: at };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Implicit review: stability AND lastReview move by `credit`; difficulty is only ever set by explicit grades. */
const lerpMemory = (m: Memory, full: Memory, credit: number): Memory => ({
  stability: lerp(m.stability, full.stability, credit),
  difficulty: m.difficulty,
  lastReview: instantFromMs(Math.round(lerp(instantMs(m.lastReview), instantMs(full.lastReview), credit))),
});

export const compareAttempts = (a: Attempt, b: Attempt): number =>
  compareInstantThenId({ at: a.fields.at, id: a.id }, { at: b.fields.at, id: b.id });

const passed = (a: AttemptFields) => a.grade !== 'again';

/**
 * after_reveal pass ≤1 · hinted pass ≥2 · unaided pass ≥3 · diagnostic placement caps at 3 ·
 * applied unaided ≥4 · edge case unaided ≥7d after the previous unaided pass, from ≥4, = 5 ·
 * 'again' from ≥3 steps down one.
 */
function promote(level: Level, a: AttemptFields, lastUnaidedPass: Instant | null): Level {
  if (!passed(a)) return level >= 3 ? ((level - 1) as Level) : level;
  if (a.help === 'after_reveal') return Math.max(level, 1) as Level;
  if (a.help === 'hinted') return Math.max(level, 2) as Level;
  if (a.mode === 'diagnostic') return Math.max(level, 3) as Level;
  const spaced = lastUnaidedPass !== null && instantMs(a.at) - instantMs(lastUnaidedPass) >= EDGE_CASE_GAP_MS;
  if (a.edgeCase && spaced && level >= 4) return 5;
  return Math.max(level, APPLIED_MODES.has(a.mode) ? 4 : 3) as Level;
}

interface Fold {
  level: Level;
  memory: Memory | null;
  lastUnaidedPass: Instant | null;
}

/**
 * Mastery is NEVER stored. Undo or forget an attempt and the next call is already correct.
 * Attempts fold in (at, id) order so every device agrees; attempts after `now` or on
 * subskills outside the graph are ignored. Failures do not propagate in v1.
 */
export function deriveMastery(graph: SkillGraph, attempts: readonly Attempt[], now: Instant): Mastery {
  const state = new Map<SubskillId, Fold>(graph.subskills.map((s) => [s.id, { level: 0, memory: null, lastUnaidedPass: null }]));
  const credits = new Map<SubskillId, ReadonlyMap<SubskillId, number>>();
  const nowMs = instantMs(now);
  const ordered = attempts.filter((a) => state.has(a.fields.subskill) && instantMs(a.fields.at) <= nowMs).sort(compareAttempts);
  for (const { fields: a } of ordered) {
    const s = state.get(a.subskill) as Fold;
    s.memory = fsrsReview(s.memory, a.grade, a.at);
    s.level = promote(s.level, a, s.lastUnaidedPass);
    if (!passed(a) || a.help !== 'unaided') continue;
    s.lastUnaidedPass = a.at;
    let credit = credits.get(a.subskill);
    if (!credit) credits.set(a.subskill, (credit = encompassCredit(graph, a.subskill)));
    for (const [p, c] of credit) {
      const prereq = state.get(p);
      if (!prereq?.memory || c < FIRE_MIN_CREDIT) continue;
      prereq.memory = lerpMemory(prereq.memory, fsrsReview(prereq.memory, 'good', a.at), c);
    }
  }
  return new Map(
    [...state].map(([id, s]) => [id, { level: s.level, memory: s.memory, retrievability: s.memory ? retrievability(s.memory, now) : null }]),
  );
}

const levelOf = (m: Mastery, id: SubskillId): Level => m.get(id)?.level ?? 0;

/** Subskills not yet at 3 whose every prerequisite is at 3 or above. */
export function frontier(graph: SkillGraph, mastery: Mastery): readonly SubskillId[] {
  return graph.subskills
    .filter((s) => levelOf(mastery, s.id) < 3 && prerequisitesOf(graph, s.id).every((p) => levelOf(mastery, p) >= 3))
    .map((s) => s.id);
}

export interface DrillPlan {
  readonly track: ItemId<'skill_track'>;
  readonly target: SubskillId;
  readonly refreshes: readonly SubskillId[];
  readonly why: 'frontier' | 'fading';
}

const forgettingRisk = (m: Mastery, id: SubskillId): number => {
  const r = m.get(id)?.retrievability;
  return r === null || r === undefined ? 0 : 1 - r;
};

/** Fading ancestors this drill would implicitly refresh, most at-risk first, with their summed weight. */
function refreshesFor(graph: SkillGraph, mastery: Mastery, target: SubskillId): { ids: readonly SubskillId[]; weight: number } {
  const fading = [...encompassCredit(graph, target)]
    .filter(([p, c]) => c >= FIRE_MIN_CREDIT && (mastery.get(p)?.retrievability ?? 1) < DESIRED_RETENTION)
    .map(([p, c]) => ({ p, w: c * forgettingRisk(mastery, p) }))
    .sort((a, b) => b.w - a.w || (a.p < b.p ? -1 : a.p > b.p ? 1 : 0));
  return { ids: fading.map((x) => x.p), weight: fading.reduce((sum, x) => sum + x.w, 0) };
}

/** One question: maximise frontier progress + Σ encompassCredit × forgetting-risk over ancestors. Only slotted tracks. */
export function nextDrill(read: ItemReader, now: Instant): DrillPlan | null {
  const slots = read.list('learn_slots').find((s) => s.lifecycle === 'live');
  if (!slots) return null;
  let best: { plan: DrillPlan; score: number } | null = null;
  for (const trackId of [slots.fields.first, slots.fields.second]) {
    if (trackId === null) continue;
    const track = read.get(trackId);
    if (!track || track.lifecycle !== 'live' || track.fields.phase === 'complete' || track.fields.phase === 'parked') continue;
    const graph = track.fields.graph;
    const attempts = read.list('attempt').filter((a) => a.lifecycle === 'live' && a.fields.track === trackId);
    const mastery = deriveMastery(graph, attempts, now);
    const frontierIds = new Set(frontier(graph, mastery));
    for (const { id } of graph.subskills) {
      const m = mastery.get(id);
      const fadingSelf = (m?.level ?? 0) >= 3 && (m?.retrievability ?? 1) < DESIRED_RETENTION;
      if (!frontierIds.has(id) && !fadingSelf) continue;
      const refresh = refreshesFor(graph, mastery, id);
      const score = (frontierIds.has(id) ? 1 : forgettingRisk(mastery, id)) + refresh.weight;
      if (best === null || score > best.score) {
        best = { score, plan: { track: trackId, target: id, refreshes: refresh.ids, why: frontierIds.has(id) ? 'frontier' : 'fading' } };
      }
    }
  }
  return best?.plan ?? null;
}

export type DrillState =
  | { readonly phase: 'asking'; readonly attempts: 0 | 1 }
  /** ≥2 genuine attempts. */
  | { readonly phase: 'struggling'; readonly attempts: number }
  | { readonly phase: 'passed' }
  | { readonly phase: 'revealed' };
export type SocraticMove = 'ask' | 'narrow' | 'reveal' | 'close';

/** A reveal is itself recorded as an attempt (help: 'after_reveal'), so there is no separate drill row. */
export function drillState(attemptsForDrill: readonly Attempt[]): DrillState {
  let misses = 0;
  for (const { fields: a } of [...attemptsForDrill].sort(compareAttempts)) {
    if (a.help === 'after_reveal') return { phase: 'revealed' };
    if (passed(a)) return { phase: 'passed' };
    misses++;
  }
  return misses >= 2 ? { phase: 'struggling', attempts: misses } : { phase: 'asking', attempts: misses as 0 | 1 };
}

export function allowedMoves(s: DrillState): readonly SocraticMove[] {
  switch (s.phase) {
    case 'asking':
      return ['ask', 'narrow'];
    case 'struggling':
      return ['narrow', 'reveal'];
    case 'passed':
    case 'revealed':
      return ['close'];
  }
}

export type RevealPermit = Brand<{ readonly drill: DrillId }, 'RevealPermit'>;
export function permitReveal(drill: DrillId, state: Extract<DrillState, { phase: 'struggling' }>): RevealPermit {
  if (state.phase !== 'struggling' || state.attempts < 2) throw new RangeError('a reveal needs at least 2 genuine attempts');
  return { drill } as RevealPermit;
}

/** Every subskill ≥3, one integrative_final pass, ≥1 real_world_rep. */
export function assessmentGate(
  g: SkillGraph,
  m: Mastery,
  a: readonly Attempt[],
): { readonly ready: true } | { readonly ready: false; readonly missing: NonEmpty<string> } {
  const missing = g.subskills.filter((s) => levelOf(m, s.id) < 3).map((s) => `${s.name} is below level 3`);
  if (!a.some((x) => x.fields.mode === 'integrative_final' && passed(x.fields) && x.fields.help !== 'after_reveal')) {
    missing.push('an integrative final pass');
  }
  if (!a.some((x) => x.fields.mode === 'real_world_rep')) missing.push('a real-world rep');
  return isNonEmpty(missing) ? { ready: false, missing } : { ready: true };
}

/**
 * Returns the CAS op on the singleton, or 'full'. Two racing devices conflict
 * instead of exceeding the cap. Claiming a slotted track re-asserts its slot.
 */
export function claimSlot(slots: Item<'learn_slots'>, track: ItemId<'skill_track'>): AnyOp | 'full' {
  const { first, second } = slots.fields;
  if (first === track || (first === null && second !== track)) return edit(slots, { first: track });
  if (second === track || second === null) return edit(slots, { second: track });
  return 'full';
}
