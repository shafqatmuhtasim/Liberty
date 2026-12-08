import type { Item, ItemReader, SpaceId } from '@liberty/module-sdk';
import { bound, defineModule, f } from '@liberty/module-sdk';

export type MicroTask = Item<'task'>;

/** Work already started comes first, then the rest in the order it was made. */
function byDoingThenId(a: MicroTask, b: MicroTask): number {
  const doing = Number(b.fields.state === 'doing') - Number(a.fields.state === 'doing');
  if (doing !== 0) return doing;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The While-You-Wait queue: live micro tasks that are still open. `null` means every Space. Dropped tasks
 * are as finished as done ones, so they never come back here.
 */
export function microQueue(read: ItemReader, spaceId: SpaceId | null): readonly MicroTask[] {
  const tasks = spaceId === null ? read.list('task') : read.list('task', spaceId);
  return tasks
    .filter((t) => t.lifecycle === 'live' && t.fields.size === 'micro' && t.fields.state !== 'done' && t.fields.state !== 'dropped')
    .toSorted(byDoingThenId);
}

export const contract = defineModule({
  id: 'agents',
  version: '1.0.0',
  blocks: {
    queue: bound({ spaceId: f.opt(f.ref('space')) }, (p, read) => microQueue(read, p.spaceId)),
  },
});
