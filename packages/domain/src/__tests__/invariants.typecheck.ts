/**
 * Checked by `tsc --strict --noEmit` only; never executed. Every expected-error
 * line is an invariant: if it ever compiles, the build fails on the unused directive.
 */
import type {
  AnyOp,
  DrillId,
  ExternalText,
  FieldsOf,
  Infer,
  Instant,
  IsoDate,
  Item,
  ItemId,
  ItemReader,
  LiberDraftable,
  LockdownBridge,
  NonEmpty,
  Persistable,
  Priorities,
  Proposal,
  SkillGraph,
  Stance,
  SubskillId,
  SyncEntity,
  Taint,
  TighteningEdit,
  Disposition,
} from '../index';
import { archive, clampRemoteTighten, CORE_BLOCKS, create, edit, permitReveal, WRITE_POLICY } from '../index';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const proves = <T extends true>(): T => true as T;

declare const read: ItemReader;
declare const task: Item<'task'>;
declare const attempt: Item<'attempt'>;
declare const habitLog: Item<'habit_log'>;
declare const observation: Item<'observation'>;
declare const slots: Item<'learn_slots'>;
declare const ext: ExternalText;
declare const proposal: Proposal;
declare const taskId: ItemId<'task'>;
declare const remote: Extract<LockdownBridge, { role: 'remote' }>;
declare const now: Instant;

export function derivedTypesAreExact() {
  proves<Equal<FieldsOf<'skill_track'>['graph'], SkillGraph>>();
  proves<Equal<FieldsOf<'day_plan'>['priorities'], Priorities>>();
  proves<Equal<FieldsOf<'task'>['due'], IsoDate | null>>();
  proves<Equal<FieldsOf<'task'>['parent'], ItemId<'task'> | null>>();
  proves<Equal<FieldsOf<'attempt'>['subskill'], SubskillId>>();
  proves<Equal<FieldsOf<'attempt'>['drill'], DrillId>>();
  proves<Equal<FieldsOf<'learn_slots'>, { readonly first: ItemId<'skill_track'> | null; readonly second: ItemId<'skill_track'> | null }>>();
  proves<Equal<Infer<(typeof CORE_BLOCKS)['metric_chart']['params']>['metric'], 'sleep_hours' | 'mood' | 'coding_minutes' | 'distraction_minutes' | 'habit_hit_rate' | 'tasks_done'>>();
  proves<Equal<(typeof WRITE_POLICY)[Stance][Taint] extends Disposition ? true : false, true>>();
  proves<Equal<Persistable['e'], 'item' | 'card'>>();
}

export function legalCallsCompile(): readonly AnyOp[] {
  const created = create('task', null, { title: 'Ship', state: 'todo', size: 'micro', due: null, parent: null });
  const t = read.get(created.id);
  return [created, edit(task, { state: 'done' }), edit(task, {}, 'new body'), archive(task), ...(t ? [archive(t)] : [])];
}

export function invariantsThatMustNotCompile() {
  // @ts-expect-error append-only evidence cannot be edited
  edit(attempt, { grade: 'easy' });
  // @ts-expect-error append-only habit logs cannot be edited
  edit(habitLog, { result: 'done' });
  // @ts-expect-error append-only observations cannot be archived
  archive(observation);
  // @ts-expect-error an edit cannot set a field the kind does not have
  edit(task, { grade: 'easy' });
  // @ts-expect-error there is no "overdue" state; past due renders as carried
  edit(task, { state: 'overdue' });
  // @ts-expect-error learn_slots has no third slot to fill
  edit(slots, { third: null });
  // @ts-expect-error create checks every field of the kind
  create('task', null, { title: 'x', state: 'todo' });
  // @ts-expect-error privileged state is not an item kind
  read.list('policy');
  // @ts-expect-error item ids carry their kind
  const habit: ItemId<'habit'> = taskId;
  // @ts-expect-error a bare string is not an item id
  const raw: ItemId<'task'> = 'task-1';
  // @ts-expect-error external text is not a string
  const leaked: string = ext;
  // @ts-expect-error a string cannot pose as external text
  const forged: ExternalText = 'hello';
  // @ts-expect-error a structural look-alike cannot pose as external text
  const lookalike: ExternalText = { toString: () => 'x', toJSON: () => 'x' };
  // @ts-expect-error a model cannot draft a loosening edit
  const release: LiberDraftable = { do: 'lock.tighten', edits: [{ edit: 'lock.release' }] };
  // @ts-expect-error a model cannot draft a gauntlet loosening edit
  const loosen: LiberDraftable = { do: 'lock.tighten', edits: [{ edit: 'gauntlet.loosen', rules: { cooldownSec: 5 } }] };
  // @ts-expect-error a model cannot draft connector config
  const connector: LiberDraftable = { do: 'connector.put', connector: 'c', config: {} };
  // @ts-expect-error the remote bridge cannot carry a loosening edit
  void remote.tighten([{ edit: 'lock.shorten', until: now }]);
  // @ts-expect-error the remote bridge has no `apply`
  void remote.apply([{ edit: 'lock.release' }]);
  // @ts-expect-error the remote clamp only accepts tightening edits
  clampRemoteTighten([{ edit: 'lock.release' }], now);
  // @ts-expect-error proposals carry text and are never persisted on device
  const persisted: Persistable = { e: 'proposal', v: proposal };
  // @ts-expect-error a reveal needs the struggling state
  permitReveal('d' as DrillId, { phase: 'asking', attempts: 1 });
  // @ts-expect-error priorities hold at most three tasks
  const four: Priorities = [taskId, taskId, taskId, taskId];
  // @ts-expect-error a change set needs at least one op
  const none: NonEmpty<AnyOp> = [];
  const tighten: readonly TighteningEdit[] = [];
  const entity: SyncEntity | null = null;
  return [habit, raw, leaked, forged, lookalike, release, loosen, connector, persisted, four, none, tighten, entity];
}
