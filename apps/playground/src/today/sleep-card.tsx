import { Card, Meter } from "@liberty/ds";

/** Last night's sleep against the eight hours: 5h 50m is 17 and a half of 24 cells, 20 minutes each. */
const SLEEP = { value: (350 / 480) * 100, valueText: "5 hours 50 minutes of 8", label: "Last night’s sleep" } as const;

/** The wide card: when you slept, how long, and the meter. */
export function SleepCard() {
  return (
    <Card variant="floating" role="group" aria-label="Last night" className="w-72 shrink-0 @max-scenery-narrow:hidden">
      <div className="mb-3 flex items-baseline justify-between text-caption font-medium text-ink-3">
        <span>Last night</span>
        <span className="tabular-nums">01:20 – 07:10</span>
      </div>
      <p className="text-subtitle font-medium tracking-tight tabular-nums">
        5h 50m<small className="ms-1.5 text-label font-normal text-ink-3">of 8h</small>
      </p>
      <Meter {...SLEEP} className="mt-3" />
    </Card>
  );
}

/** The narrow card, for a phone or a room with its drawer open: the figure beside the meter. */
export function SleepStrip() {
  return (
    <Card variant="floating" padding="none" role="group" aria-label="Last night" className="mt-3">
      <div className="flex items-center gap-3.5 px-3.5 py-3">
        <p className="text-body font-medium tabular-nums">
          5h 50m<small className="block text-caption font-normal text-ink-3">last night</small>
        </p>
        <Meter {...SLEEP} size="sm" className="flex-1" />
      </div>
    </Card>
  );
}
