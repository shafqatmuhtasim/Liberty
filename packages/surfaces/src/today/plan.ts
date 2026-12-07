import { useItems } from "@liberty/client";
import { toast } from "@liberty/ds";
import type { Item, ItemId, Priorities } from "@liberty/domain";
import { archive, create, edit } from "@liberty/domain";
import { useCommit } from "../shell/actions";
import { localDay } from "../shell/time";

export const MAX_PRIORITIES = 3;

/** Today's priority stack: the day plan's one to three tasks, and how to pin or unpin one. */
export function usePlan() {
  const commit = useCommit();
  const today = localDay();
  const plan: Item<"day_plan"> | undefined = useItems("day_plan").find((item) => item.fields.on === today);
  const pinned: readonly ItemId<"task">[] = plan ? plan.fields.priorities : [];

  const toggle = (task: Item<"task">) => {
    const title = task.fields.title;
    if (pinned.includes(task.id)) {
      const rest = pinned.filter((id) => id !== task.id);
      if (!plan) return;
      void commit(`Unpinned “${title}”`, rest.length === 0 ? archive(plan) : edit(plan, { priorities: rest as unknown as Priorities }));
      return;
    }
    if (pinned.length >= MAX_PRIORITIES) {
      toast("Three is the cap. Unpin one first.");
      return;
    }
    const next = [...pinned, task.id] as unknown as Priorities;
    void commit(`Pinned “${title}” to today`, plan ? edit(plan, { priorities: next }) : create("day_plan", null, { on: today, priorities: next }));
  };

  return { pinned, toggle };
}
