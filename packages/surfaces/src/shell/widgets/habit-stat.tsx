import { create } from "@liberty/domain";
import { Button, CheckCircleIcon, CheckIcon, StatBars } from "@liberty/ds";
import { announce } from "../actions";
import { localDay } from "../time";
import type { BlockOf } from "./hydration";
import { BLOCK_NAME, ofKind, useHydratedBlock, useOptionalItems, useOptionalLiberty } from "./hydration";
import { buildHabitStatModel } from "./stat-model";
import { Quiet, WidgetCard } from "./widget-grid";

/** Live habit consistency stat card using DS `StatBars` and an instant `Done today` / `Held today` commit. */
export function HabitStatWidget({ block }: { readonly block: BlockOf<"habit_rhythm"> }) {
  const store = useOptionalLiberty();
  const habit = ofKind(useHydratedBlock(block), "habit")[0];
  const allLogs = useOptionalItems("habit_log");
  const today = localDay();

  if (!habit) {
    return (
      <WidgetCard title={BLOCK_NAME.habit_rhythm}>
        <Quiet>This habit is archived or gone.</Quiet>
      </WidgetCard>
    );
  }

  const logs = allLogs.filter((log) => log.fields.habit === block.params.habit);
  const model = buildHabitStatModel(habit, logs, { today, windowDays: block.params.days });

  const markToday = () => {
    if (!store) return;
    const op = create("habit_log", habit.spaceId, { habit: habit.id, on: today, result: "done" });
    const { commandId, settled } = store.submit(op);
    void settled.then((outcome) => {
      announce(store, outcome, `${model.verb}: ${habit.fields.title}`, commandId);
    });
  };

  return (
    <div className="arrive flex min-w-0 flex-col gap-2">
      <StatBars
        label={model.label}
        value={model.value}
        detail={model.detail}
        detailTone={model.detailTone}
        bars={model.bars}
        summary={model.summary}
      />
      <div className="flex items-center justify-between px-1">
        {model.doneToday ? (
          <p className="flex items-center gap-1.5 text-caption text-positive-text">
            <CheckCircleIcon size={14} filled />
            {model.verb}
          </p>
        ) : (
          <Button variant="secondary" size="xs" icon={<CheckIcon />} disabled={!store} onClick={markToday}>
            {model.verb}
          </Button>
        )}
      </div>
    </div>
  );
}
