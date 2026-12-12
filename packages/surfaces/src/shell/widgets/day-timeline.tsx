import type { ItemId } from "@liberty/domain";
import { DayTrack, Row, Rows } from "@liberty/ds";
import { useEffect, useState } from "react";
import { useOptionalShell } from "../context";
import { useOptionalSplit } from "../split-context";
import { localDay } from "../time";
import { BLOCK_NAME, useOptionalItems, useOptionalSyncStatus } from "./hydration";
import type { BlockOf } from "./hydration";
import { buildDayTimelineModel } from "./timeline-model";
import { Quiet, WidgetCard } from "./widget-grid";

const TICK_MS = 60_000;

function useMinuteClock(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const handle = window.setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      window.clearInterval(handle);
    };
  }, [active]);
  return now;
}

/** Live 08:00-20:00 horizontal day schedule track backed by `useItems("event")` and Space colors. */
export function DayTimelineWidget({ block }: { readonly block: BlockOf<"day_timeline"> }) {
  const shell = useOptionalShell();
  const split = useOptionalSplit();
  const events = useOptionalItems("event");
  const spaces = useOptionalItems("space");
  const synced = useOptionalSyncStatus().at >= 0;
  const isToday = block.params.on === localDay();
  const nowMs = useMinuteClock(isToday);

  const model = buildDayTimelineModel({
    on: block.params.on,
    events,
    spaces,
    nowMs,
  });

  if (!synced) {
    return (
      <WidgetCard title={BLOCK_NAME.day_timeline}>
        <Quiet>Reading your schedule.</Quiet>
      </WidgetCard>
    );
  }

  const handleEvent = (id: string) => {
    const match = events.find((event) => event.id === id);
    if (match?.spaceId) {
      const space = spaces.find((s) => s.id === match.spaceId);
      split.openSplitTab(
        { kind: "space", id: match.spaceId, eventId: match.id as ItemId<"event"> },
        space?.fields.name ?? "Space",
      );
      return;
    }
    shell?.go("today");
  };

  return (
    <div className="arrive @container flex flex-col gap-1">
      <DayTrack
        freeLabel={model.freeLabel}
        dayLabel={model.dayLabel}
        events={model.events}
        laneCount={model.laneCount}
        nowPct={model.nowPct}
        onEvent={handleEvent}
      />
      {model.events.length > 0 ? (
        <div className="hidden @max-widget-three:block">
          <Rows label={`${model.dayLabel} blocks`}>
            {model.events.map((event) => (
              <Row
                key={event.id}
                leading={<span className="text-ink-3 tabular-nums">{event.timeLabel}</span>}
                title={event.title}
                onPress={() => {
                  handleEvent(event.id);
                }}
              />
            ))}
          </Rows>
        </div>
      ) : null}
    </div>
  );
}
