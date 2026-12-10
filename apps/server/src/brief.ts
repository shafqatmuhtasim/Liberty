import type { AnyItem, CardView, Instant, Item, KindName, LockdownStatus, StateVersion } from '@liberty/domain';
import { DESIRED_RETENTION, deriveMastery, frontier } from '@liberty/domain';
import type { UserPort } from '@liberty/engine';
import type { AgentPresence } from './desktop';
import type { LockdownSchedulerStatus } from './scheduler';
import type { LockdownConfig } from './settings';

export type BriefKind = 'morning' | 'afternoon' | 'evening';

export interface BriefPriorityItem {
  readonly id: string;
  readonly title: string;
  readonly state: 'todo' | 'doing' | 'done' | 'dropped';
  readonly due: string | null;
  readonly carried: boolean;
  readonly spaceName: string | null;
}

export interface DailyBrief {
  readonly kind: BriefKind;
  readonly at: string;
  readonly day: string;
  readonly headline: string;
  readonly priorities: readonly BriefPriorityItem[];
  readonly tasks: {
    readonly open: number;
    readonly doing: number;
    readonly done: number;
    readonly carried: number;
    readonly micro: number;
  };
  readonly habits: {
    readonly doneToday: number;
    readonly total: number;
    readonly remaining: readonly string[];
  };
  readonly inbox: {
    readonly total: number;
    readonly now: number;
    readonly soon: number;
    readonly fyi: number;
    readonly bySource: Readonly<Record<string, number>>;
  };
  readonly learn: {
    readonly activeTrackGoal: string | null;
    readonly trackId: string | null;
    readonly masteredCount: number;
    readonly totalSubskills: number;
    readonly dueCount: number;
    readonly nextSubskill: string | null;
  };
  readonly lockdown: {
    readonly locked: boolean;
    readonly activePreset: string | null;
    readonly until: string | null;
    readonly completed7d: number;
    readonly brokenOut7d: number;
    readonly nextWindow: LockdownSchedulerStatus['nextWindow'];
  };
  readonly checkIn: {
    readonly loggedToday: boolean;
    readonly energy: string | null;
    readonly mood: number | null;
  };
  readonly agents: readonly AgentPresence[];
}

function localDayOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function kindFor(date: Date, requested?: string): BriefKind {
  if (requested === 'morning' || requested === 'afternoon' || requested === 'evening') return requested;
  const hour = date.getHours();
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

function liveOf<K extends KindName>(items: readonly AnyItem[], kind: K): Item<K>[] {
  return items.filter((item) => item.kind === kind && item.lifecycle === 'live') as unknown as Item<K>[];
}

function rankOpenTasks(tasks: readonly Item<'task'>[]): Item<'task'>[] {
  return tasks
    .filter((t) => t.fields.state === 'todo' || t.fields.state === 'doing')
    .toSorted(
      (a, b) =>
        Number(b.fields.state === 'doing') - Number(a.fields.state === 'doing') ||
        (a.fields.due ?? '9999-12-31').localeCompare(b.fields.due ?? '9999-12-31') ||
        a.id.localeCompare(b.id),
    );
}

/**
 * Builds a deterministic Morning Brief / Evening Review from real live PG state, card metadata,
 * mastery state, habits, coding agents, and Lockdown ledger. Never reads unpulled external card bodies.
 */
export async function buildDailyBrief(deps: {
  readonly user: UserPort;
  readonly lockdown: LockdownStatus;
  readonly lockdownConfig: LockdownConfig;
  readonly scheduler: LockdownSchedulerStatus;
  readonly agents: readonly AgentPresence[];
  readonly nowDate: Date;
  readonly kind?: string;
}): Promise<DailyBrief> {
  const { user, lockdown, lockdownConfig, scheduler, agents, nowDate } = deps;
  const nowIso = nowDate.toISOString() as Instant;
  const day = localDayOf(nowDate);
  const kind = kindFor(nowDate, deps.kind);

  const [delta, cards] = await Promise.all([user.changes(0 as StateVersion), user.cards()]);
  const allItems = delta.upserts.flatMap((e) => (e.e === 'item' ? [e.v] : []));

  const spaces = liveOf(allItems, 'space');
  const spaceNameOf = (id: string | null) => (id ? (spaces.find((s) => s.id === id)?.fields.name ?? null) : null);

  const tasks = liveOf(allItems, 'task');
  const openTasks = rankOpenTasks(tasks);
  const doingCount = openTasks.filter((t) => t.fields.state === 'doing').length;
  const doneCount = tasks.filter((t) => t.fields.state === 'done').length;
  const carriedCount = openTasks.filter((t) => t.fields.due !== null && t.fields.due < day).length;
  const microCount = openTasks.filter((t) => t.fields.size === 'micro').length;

  const dayPlan = liveOf(allItems, 'day_plan').find((p) => p.fields.on === day);
  const pinnedIds = dayPlan?.fields.priorities ?? [];
  const pinnedTasks = pinnedIds
    .map((id) => tasks.find((t) => t.id === id))
    .filter((t): t is Item<'task'> => t !== undefined);
  const prioritySource = pinnedTasks.length > 0 ? pinnedTasks : openTasks.slice(0, 3);
  const priorities: BriefPriorityItem[] = prioritySource.map((t) => ({
    id: t.id,
    title: t.fields.title,
    state: t.fields.state,
    due: t.fields.due,
    carried: t.fields.due !== null && t.fields.due < day && (t.fields.state === 'todo' || t.fields.state === 'doing'),
    spaceName: spaceNameOf(t.spaceId),
  }));

  const habits = liveOf(allItems, 'habit');
  const todayHabitLogs = liveOf(allItems, 'habit_log').filter((l) => l.fields.on === day);
  const doneHabitIds = new Set(todayHabitLogs.filter((l) => l.fields.result === 'done').map((l) => l.fields.habit));
  const remainingHabits = habits.filter((h) => !doneHabitIds.has(h.id)).map((h) => h.fields.title);

  const checkInItem = liveOf(allItems, 'check_in').find((c) => c.fields.on === day);

  // Inbox counts strictly from CardMeta fields.
  const inboxBySource: Record<string, number> = {};
  let nowCards = 0;
  let soonCards = 0;
  let fyiCards = 0;
  for (const card of cards as readonly CardView[]) {
    inboxBySource[card.source] = (inboxBySource[card.source] ?? 0) + 1;
    if (card.urgency === 'now') nowCards++;
    else if (card.urgency === 'soon') soonCards++;
    else fyiCards++;
  }

  // Learn mastery frontier from active slot or first live track.
  const tracks = liveOf(allItems, 'skill_track');
  const slots = liveOf(allItems, 'learn_slots')[0];
  const activeTrack =
    tracks.find((t) => t.id === slots?.fields.first) ??
    tracks.find((t) => t.id === slots?.fields.second) ??
    tracks[0] ??
    null;
  let masteredCount = 0;
  let totalSubskills = 0;
  let dueCount = 0;
  let nextSubskill: string | null = null;
  if (activeTrack) {
    const attempts = liveOf(allItems, 'attempt').filter((a) => a.fields.track === activeTrack.id);
    const states = deriveMastery(activeTrack.fields.graph, attempts, nowIso);
    const readyFrontier = frontier(activeTrack.fields.graph, states);
    totalSubskills = activeTrack.fields.graph.subskills.length;
    for (const st of states.values()) {
      if (st.level >= 3) masteredCount++;
      if (st.retrievability !== null && st.retrievability < DESIRED_RETENTION) dueCount++;
    }
    const firstId = readyFrontier[0] ?? activeTrack.fields.graph.subskills[0]?.id;
    nextSubskill = activeTrack.fields.graph.subskills.find((s) => s.id === firstId)?.name ?? null;
  }

  const weekAgoMs = nowDate.getTime() - 7 * 86_400_000;
  const recentHistory = lockdownConfig.history.filter((h) => Date.parse(h.startedAt) >= weekAgoMs);
  const completed7d = recentHistory.filter((h) => h.outcome === 'completed' || (h.outcome === 'active' && Date.parse(h.until) <= nowDate.getTime())).length;
  const brokenOut7d = recentHistory.filter((h) => h.outcome === 'broken_out').length;

  const firstPriority = priorities.find((p) => p.state === 'todo' || p.state === 'doing') ?? priorities[0];
  const isCleanSlate = spaces.length === 0 && tasks.length === 0 && tracks.length === 0 && habits.length === 0;
  const headline = isCleanSlate
    ? 'Clean slate — create your first Space or tell Liber what you’re building.'
    : kind === 'evening'
      ? `${doneCount} done today${habits.length > 0 ? `, ${doneHabitIds.size}/${habits.length} habits logged` : ''}${firstPriority ? ` — tomorrow starts with “${firstPriority.title}”` : ''}.`
      : firstPriority
        ? `Lead with “${firstPriority.title}”${nowCards > 0 ? ` · ${nowCards} inbox ${nowCards === 1 ? 'card' : 'cards'} marked Now` : ''}${dueCount > 0 ? ` · ${dueCount} drill ${dueCount === 1 ? 'rep' : 'reps'} due` : ''}.`
        : `${openTasks.length} open ${openTasks.length === 1 ? 'task' : 'tasks'}${nowCards > 0 ? ` · ${nowCards} Now in Inbox` : ' · Inbox clear'}.`;

  return {
    kind,
    at: nowIso,
    day,
    headline,
    priorities,
    tasks: {
      open: openTasks.length,
      doing: doingCount,
      done: doneCount,
      carried: carriedCount,
      micro: microCount,
    },
    habits: {
      doneToday: doneHabitIds.size,
      total: habits.length,
      remaining: remainingHabits,
    },
    inbox: {
      total: cards.length,
      now: nowCards,
      soon: soonCards,
      fyi: fyiCards,
      bySource: inboxBySource,
    },
    learn: {
      activeTrackGoal: activeTrack?.fields.goal ?? null,
      trackId: activeTrack?.id ?? null,
      masteredCount,
      totalSubskills,
      dueCount,
      nextSubskill,
    },
    lockdown: {
      locked: lockdown.lock.state === 'locked',
      activePreset: lockdown.lock.state === 'locked' ? lockdown.lock.preset : null,
      until: lockdown.lock.state === 'locked' ? lockdown.lock.until : null,
      completed7d,
      brokenOut7d,
      nextWindow: scheduler.nextWindow,
    },
    checkIn: {
      loggedToday: Boolean(checkInItem),
      energy: checkInItem?.fields.energy ?? null,
      mood: checkInItem?.fields.mood ?? null,
    },
    agents,
  };
}
