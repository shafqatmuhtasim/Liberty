import { Button, ChipButton, Field, IconButton, Select, Switch, cn, toast } from "@liberty/ds";
import { instantFromMs } from "@liberty/domain";
import { CalendarPlusIcon, LightningIcon, MoonIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import type { LockdownConfig, LockdownSchedule } from "../shell/settings-api";
import { useSystemStatus } from "../shell/system";
import { hhmm } from "../shell/time";
import { Chip, Lamp, Panel, PanelHead } from "./instrument";
import { durationShort, presetName, startEdits, useTighten } from "./presets";
import type { Preset } from "./presets";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const JS_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const DAY_NAME: Readonly<Record<(typeof DAYS)[number], string>> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};
const SETS: readonly { readonly label: string; readonly days: readonly string[] }[] = [
  { label: "Weekdays", days: ["Mon", "Tue", "Wed", "Thu", "Fri"] },
  { label: "Weekends", days: ["Sat", "Sun"] },
  { label: "Every day", days: DAYS },
];

const DAY_MIN = 24 * 60;

/** Minutes since midnight for "09:00" or "9:30". */
function clockMinutes(text: string): number | null {
  const parts = /^(\d{1,2})[:.]?(\d{2})$/.exec(text.trim());
  if (!parts) return null;
  const h = Number(parts[1]);
  const m = Number(parts[2]);
  return h > 23 || m > 59 ? null : h * 60 + m;
}

function midnightOf(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** How long a window runs, overnight ones included. */
function spanMinutes(schedule: LockdownSchedule): number | null {
  const start = clockMinutes(schedule.startTime);
  const end = clockMinutes(schedule.endTime);
  if (start === null || end === null) return null;
  return end > start ? end - start : DAY_MIN - start + end;
}

/** Whether a window is open now, when it closes if so, and when it next opens. Overnight windows belong to the day they start. */
function windowOf(schedule: LockdownSchedule, now: number): { readonly open: boolean; readonly until: number | null; readonly next: number | null } {
  const start = clockMinutes(schedule.startTime);
  const end = clockMinutes(schedule.endTime);
  if (start === null || end === null || schedule.days.length === 0) return { open: false, until: null, next: null };
  const midnight = midnightOf(now);
  const minute = (now - midnight) / 60_000;
  const day = new Date(now).getDay();
  const on = (offset: number) => schedule.days.includes(JS_DAYS[(day + offset + 7) % 7] ?? "");
  const overnight = end <= start;
  let until: number | null = null;
  if (!overnight && on(0) && minute >= start && minute < end) until = midnight + end * 60_000;
  else if (overnight && on(0) && minute >= start) until = midnight + (DAY_MIN + end) * 60_000;
  else if (overnight && on(-1) && minute < end) until = midnight + end * 60_000;
  let next: number | null = null;
  for (let offset = 0; offset <= 7 && next === null; offset++) {
    const at = midnight + (offset * DAY_MIN + start) * 60_000;
    if (on(offset) && at > now) next = at;
  }
  return { open: until !== null, until, next };
}

function nextWords(at: number, now: number): string {
  const days = Math.round((midnightOf(at) - midnightOf(now)) / 86_400_000);
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : new Date(at).toLocaleDateString(undefined, { weekday: "short" });
  return `${day} ${hhmm(at)}`;
}

function DayPills({ days }: { days: readonly string[] }) {
  return (
    <ol aria-label="Days" className="flex items-center gap-1">
      {DAYS.map((day) => {
        const on = days.includes(day);
        return (
          <li
            key={day}
            className={cn("grid size-6 place-items-center rounded-full text-micro font-medium", on ? "bg-ink text-ink-inverse" : "bg-wash text-ink-3 shadow-hairline")}
          >
            <span aria-hidden="true">{day.slice(0, 1)}</span>
            <span className="sr-only">
              {DAY_NAME[day]}: {on ? "on" : "off"}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** One recurring window: on or off, what it holds, which days, when, and while it is open, a way to arm it now. */
function ScheduleRow({
  schedule,
  presets,
  now,
  locked,
  onToggle,
  onRemove,
}: {
  schedule: LockdownSchedule;
  presets: readonly Preset[];
  now: number;
  locked: boolean;
  onToggle: (on: boolean) => void;
  onRemove: () => void;
}) {
  const { busy, run } = useTighten();
  const preset = presets.find((each) => each.id === schedule.presetId);
  const span = spanMinutes(schedule);
  const slot = windowOf(schedule, now);
  const overnight = (clockMinutes(schedule.endTime) ?? 0) <= (clockMinutes(schedule.startTime) ?? 0);
  const live = schedule.enabled && slot.open;

  const arm = () => {
    if (!preset || slot.until === null) return;
    void run(startEdits(preset, instantFromMs(slot.until), `${schedule.name}, until ${hhmm(slot.until)}`), `Locked in until ${hhmm(slot.until)}.`);
  };

  return (
    <li className={cn("arrive flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-line px-5 py-4 first:border-t-0", !schedule.enabled && "opacity-70")}>
      <Switch label={`${schedule.name} is on`} size="sm" checked={schedule.enabled} onCheckedChange={onToggle} />
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex items-center gap-2 text-body-sm font-medium text-ink">
          <span className="truncate">{schedule.name}</span>
          {live ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 text-caption font-regular text-accent-text">
              <Lamp on />
              In window now
            </span>
          ) : null}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-caption text-ink-3 tabular-nums">
          <Chip>{presetName(schedule.presetId, presets)}</Chip>
          <span className="text-label font-medium text-ink-2">
            {schedule.startTime} → {schedule.endTime}
          </span>
          {span !== null ? <span>{durationShort(span)}</span> : null}
          {overnight ? (
            <span className="inline-flex items-center gap-1">
              <MoonIcon size={12} aria-hidden="true" />
              Overnight
            </span>
          ) : null}
          {!live && schedule.enabled && slot.next !== null ? <span>Next {nextWords(slot.next, now)}</span> : null}
        </p>
      </div>
      <DayPills days={schedule.days} />
      <div className="flex items-center gap-1.5">
        {live && preset ? (
          <Button variant="light" size="sm" icon={<LightningIcon weight="fill" />} loading={busy} disabled={locked} onClick={arm}>
            {locked ? "Locked in" : "Arm now"}
          </Button>
        ) : null}
        <IconButton label={`Remove ${schedule.name}`} icon={<TrashIcon />} onClick={onRemove} />
      </div>
    </li>
  );
}

function Labelled({ id, label, children, className }: { id: string; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-caption font-medium text-ink-3">
        {label}
      </label>
      {children}
    </div>
  );
}

/** A new window: its name, the preset it holds, the days it runs and its hours. */
function AddSchedule({ presets, onAdd, saving }: { presets: readonly Preset[]; onAdd: (schedule: LockdownSchedule) => void; saving: boolean }) {
  const id = useId();
  const [name, setName] = useState("");
  const [presetId, setPresetId] = useState<string>(presets[0]?.id ?? "");
  const [days, setDays] = useState<readonly string[]>(["Mon", "Tue", "Wed", "Thu", "Fri"]);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("12:00");
  const startMinute = clockMinutes(start);
  const endMinute = clockMinutes(end);
  const span = startMinute === null || endMinute === null || startMinute === endMinute ? null : endMinute > startMinute ? endMinute - startMinute : DAY_MIN - startMinute + endMinute;
  const chosen = presets.find((each) => each.id === presetId) ?? presets[0];
  const ready = name.trim().length > 0 && chosen !== undefined && days.length > 0 && span !== null;

  const toggle = (day: string) => {
    setDays(days.includes(day) ? days.filter((each) => each !== day) : DAYS.filter((each) => each === day || days.includes(each)));
  };

  return (
    <Panel label="Add schedule">
      <PanelHead title="Add schedule" line="Recurring weekly window." />
      <form
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          onAdd({ id: `sched-${Date.now().toString(36)}`, name: name.trim(), presetId: chosen.id, days, startTime: start.trim(), endTime: end.trim(), enabled: true });
          setName("");
        }}
      >
        <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3 px-5 pt-4 @max-room-narrow/horizon:grid-cols-1">
          <Labelled id={`${id}-name`} label="Name">
            <Field
              id={`${id}-name`}
              label="Schedule name"
              placeholder="Morning Deep Build"
              autoComplete="off"
              maxLength={48}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
              className="w-full"
            />
          </Labelled>
          <Labelled id={`${id}-preset`} label="Preset">
            <Select
              id={`${id}-preset`}
              label="Preset"
              value={chosen?.id ?? ""}
              options={presets.map((each) => ({ value: each.id, label: each.name }))}
              onValueChange={setPresetId}
              className="w-full"
            />
          </Labelled>
        </div>

        <div className="flex flex-col gap-2 px-5 pt-4">
          <span className="text-caption font-medium text-ink-3">Days</span>
          <div role="group" aria-label="Days" className="flex flex-wrap items-center gap-1.5">
            {DAYS.map((day) => {
              const on = days.includes(day);
              return (
                <ChipButton
                  key={day}
                  aria-pressed={on}
                  aria-label={DAY_NAME[day]}
                  onClick={() => {
                    toggle(day);
                  }}
                >
                  <span className={cn("flex items-center gap-1.5", on ? "text-ink" : "text-ink-3")}>
                    <Lamp on={on} />
                    {day}
                  </span>
                </ChipButton>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {SETS.map((set) => (
              <Button
                key={set.label}
                variant="quiet"
                size="xs"
                onClick={() => {
                  setDays(set.days);
                }}
              >
                {set.label}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-[minmax(0,8rem)_minmax(0,8rem)_minmax(0,1fr)] items-end gap-3 px-5 pt-3 pb-5 @max-room-narrow/horizon:grid-cols-2">
          <Labelled id={`${id}-start`} label="From">
            <Field
              id={`${id}-start`}
              label="Start time"
              placeholder="09:00"
              inputMode="numeric"
              autoComplete="off"
              value={start}
              onChange={(event) => {
                setStart(event.target.value.slice(0, 5));
              }}
              className="w-full"
            />
          </Labelled>
          <Labelled id={`${id}-end`} label="Until">
            <Field
              id={`${id}-end`}
              label="End time"
              placeholder="12:00"
              inputMode="numeric"
              autoComplete="off"
              value={end}
              onChange={(event) => {
                setEnd(event.target.value.slice(0, 5));
              }}
              className="w-full"
            />
          </Labelled>
          <p className="pb-2.5 text-label tabular-nums @max-room-narrow/horizon:col-span-2">
            {span === null ? (
              <span className="text-attention-text">Use HH:MM with different start and end times.</span>
            ) : (
              <span className="text-ink-2">
                {durationShort(span)}
                {endMinute !== null && startMinute !== null && endMinute < startMinute ? <span className="text-ink-3"> · overnight</span> : null}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-wash px-5 py-3.5">
          <p className="min-w-0 flex-1 text-caption text-ink-3">
            {ready ? `${name.trim()} · ${chosen.name} · ${days.join(" ")} · ${start} → ${end}` : "Enter a name, days, and time range."}
          </p>
          <Button type="submit" variant="light" size="sm" icon={<CalendarPlusIcon />} loading={saving} disabled={!ready}>
            Add schedule
          </Button>
        </div>
      </form>
    </Panel>
  );
}

/**
 * Schedules: windows that come round every week, each holding a preset. Liberty keeps them on the server; while a
 * window is open, Arm now locks its preset until the window closes.
 */
export function SchedulesTab({
  config,
  presets,
  now,
  locked,
  save,
}: {
  config: LockdownConfig | null;
  presets: readonly Preset[];
  now: number;
  locked: boolean;
  save: (patch: Partial<LockdownConfig>) => Promise<LockdownConfig>;
}) {
  const schedules = config?.schedules ?? [];
  const scheduler = useSystemStatus()?.lockdown.scheduler;
  const [saving, setSaving] = useState(false);
  const on = schedules.filter((schedule) => schedule.enabled).length;
  const weekly = schedules.filter((schedule) => schedule.enabled).reduce((sum, schedule) => sum + (spanMinutes(schedule) ?? 0) * schedule.days.length, 0);

  const persist = (next: readonly LockdownSchedule[], done: string, undo?: readonly LockdownSchedule[]) => {
    setSaving(true);
    save({ schedules: next })
      .then(() => {
        toast(
          done,
          undo
            ? {
                action: {
                  label: "Undo",
                  onAction: () => {
                    persist(undo, "Schedule restored");
                  },
                },
              }
            : {},
        );
      })
      .catch(() => {
        toast("Couldn’t reach the server. Nothing changed.");
      })
      .finally(() => {
        setSaving(false);
      });
  };

  return (
    <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-7 @max-split/horizon:grid-cols-1">
      <Panel label="Schedules">
        <PanelHead
          title="Schedules"
          line={
            schedules.length === 0
              ? "No schedules yet."
              : `${String(on)} of ${String(schedules.length)} active · ${durationShort(weekly)}/week${scheduler && scheduler.enabledCount > 0 ? " · Auto-arms on schedule" : ""}.`
          }
        />
        <div className="mt-3.5">
          {schedules.length > 0 ? (
            <ul aria-label="Schedules" className="flex flex-col border-t border-line">
              {schedules.map((schedule) => (
                <ScheduleRow
                  key={schedule.id}
                  schedule={schedule}
                  presets={presets}
                  now={now}
                  locked={locked}
                  onToggle={(enabled) => {
                    persist(
                      schedules.map((each) => (each.id === schedule.id ? { ...each, enabled } : each)),
                      enabled ? `${schedule.name} is on` : `${schedule.name} is off`,
                    );
                  }}
                  onRemove={() => {
                    persist(
                      schedules.filter((each) => each.id !== schedule.id),
                      `Removed ${schedule.name}`,
                      schedules,
                    );
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 border-t border-line px-5 py-6 text-label text-ink-3">
              <PlusIcon size={14} aria-hidden="true" />
              Add a recurring focus or sleep window.
            </p>
          )}
        </div>
      </Panel>
      {config ? (
        <AddSchedule
          presets={presets}
          saving={saving}
          onAdd={(schedule) => {
            persist([...schedules, schedule], `Added ${schedule.name}`);
          }}
        />
      ) : (
        <Panel label="Schedules unavailable">
          <p className="px-5 py-6 text-label text-ink-3">Server offline. Schedules can’t be edited right now.</p>
        </Panel>
      )}
    </div>
  );
}
