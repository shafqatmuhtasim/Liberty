import type { AnyOp, CommandId, IsoDate, NonEmpty, SpaceId, StateVersion } from '@liberty/domain';
import { create, isSkillGraph, newItemId, parseSkillGraph } from '@liberty/domain';
import type { UserPort } from '@liberty/engine';

/** Fixed, so two servers booting at once replay one command instead of seeding twice. */
export const SEED_COMMAND_ID = '5eed5eed-0000-4000-8000-000000000001' as CommandId;

const localDate = (d: Date): IsoDate => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` as IsoDate;
const plusDays = (d: Date, n: number) => localDate(new Date(d.getTime() + n * 86_400_000));

const RUST_GRAPH = {
  subskills: [
    { id: 'ownership', name: 'Ownership & moves' },
    { id: 'borrowing', name: 'Shared & mutable borrows' },
    { id: 'lifetimes', name: 'Lifetimes' },
    { id: 'smart_pointers', name: 'Box, Rc & RefCell' },
  ],
  edges: [
    { from: 'ownership', to: 'borrowing', encompass: 0.6 },
    { from: 'borrowing', to: 'lifetimes', encompass: 0.5 },
    { from: 'ownership', to: 'smart_pointers', encompass: 0.4 },
    { from: 'borrowing', to: 'smart_pointers', encompass: 0.3 },
  ],
};

/** Each space opens on its own task board. */
function space(name: string, accentHue: number, texture: 'plain' | 'grain' | 'dither' | 'glass' | 'gradient') {
  const id = newItemId<'space'>();
  const layout = [{ block: 'task_board', slot: 'main', order: 0, params: { spaceId: id } }] as const;
  return { op: 'create', kind: 'space', id, spaceId: null, fields: { name, accentHue, texture, effect: null, layout }, body: '' } as const satisfies AnyOp;
}

function task(spaceId: SpaceId, title: string, state: 'todo' | 'doing', due: IsoDate | null, size: 'micro' | 'normal' = 'normal') {
  return create('task', spaceId, { title, state, size, due, parent: null });
}

/** First boot only: a no-op whenever any live space exists. */
export async function seedInitialData(user: UserPort, now: Date = new Date()): Promise<'seeded' | 'skipped'> {
  const delta = await user.changes(0 as StateVersion);
  if (delta.upserts.some((e) => e.e === 'item' && e.v.kind === 'space' && e.v.lifecycle === 'live')) return 'skipped';

  const zitemaker = space('Zitemaker', 265, 'grain');
  const minecraft = space('Minecraft', 135, 'dither');
  const startup = space('Startup', 28, 'gradient');
  const life = space('Life', 205, 'plain');

  const tasks = [
    task(zitemaker.id, 'Ship the template gallery', 'doing', plusDays(now, 1)),
    task(zitemaker.id, 'Fix the PDF export bug', 'todo', localDate(now)),
    task(minecraft.id, 'Finish the redstone item sorter', 'todo', plusDays(now, 3)),
    task(startup.id, 'Write the investor update', 'todo', plusDays(now, 2)),
    task(startup.id, 'Call three beta users', 'todo', null),
    task(life.id, 'Book the dentist appointment', 'todo', null, 'micro'),
  ] as const;

  const habits = ['Sleep by 11:30 PM', 'Deep work block', 'Walk outside'].map((title) => create('habit', life.id, { title, direction: 'build', perWeek: 7 }));
  const plan = create('day_plan', null, { on: localDate(now), priorities: [tasks[0].id, tasks[1].id, tasks[3].id] as const });

  const graph = parseSkillGraph(RUST_GRAPH);
  if (!isSkillGraph(graph)) throw new Error(`seed skill graph is invalid: ${graph.join('; ')}`);
  const track = create('skill_track', null, { goal: 'Rust Ownership & Borrowing', graph, phase: 'diagnosing' });
  const slots = create('learn_slots', null, { first: track.id, second: null });

  const ops: NonEmpty<AnyOp> = [zitemaker, minecraft, startup, life, ...tasks, ...habits, plan, track, slots];
  const outcome = await user.submit({ commandId: SEED_COMMAND_ID, ops });
  if (outcome.kind !== 'committed') throw new Error(`seeding failed: ${JSON.stringify(outcome)}`);
  return 'seeded';
}
