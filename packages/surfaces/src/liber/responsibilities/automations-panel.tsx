import { Button, Card, ClockIcon, Field, JewelTile, PlusIcon, PulseIcon, Segmented, Switch, ToneTag } from "@liberty/ds";
import type { Tone } from "@liberty/ds";
import type { StreamRef } from "@liberty/domain";
import { useId, useRef, useState } from "react";
import { usePanelFocus } from "../../shell/context";
import { Rows, Section, Well } from "../parts";
import { request, useAction, usePolled } from "./api";
import type { Repeat } from "./logic";
import { WEEKDAYS, formatWhen, localZone, presetPrompt, ruleOfForm } from "./logic";
import { REVEALED, elementOf, useReveal } from "./reveal";
import type { Automation, Responsibility } from "./wire";
import { reminderDefaults } from "./reminder-prompt";

const reminderDomId = (id: string): string => `reminder-${id}`;

export interface AutomationsPanelProps {
  readonly prompt?: string;
  readonly stream: StreamRef;
}

const REPEATS = [
  { value: "once", label: "Once" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
] as const;
const isRepeat = (v: string): v is Repeat => REPEATS.some((r) => r.value === v);

/** The owner reviews the local time before setting a reminder. */
function NewReminder({ prompt, reload, onDone }: { prompt: string; reload: () => Promise<void>; onDone: () => void }) {
  const id = useId();
  const { busy, run } = useAction(reload);
  const key = useRef(crypto.randomUUID());
  const [initial] = useState(() => reminderDefaults(prompt));
  const [title, setTitle] = useState(initial.title);
  const [repeat, setRepeat] = useState<Repeat>(initial.repeat);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [days, setDays] = useState<readonly number[]>(initial.days);
  const [day, setDay] = useState(1);
  const [preview, setPreview] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () => {
    const built = ruleOfForm({ repeat, date, time, days, day, tz: localZone() });
    if ("error" in built) return setProblem(built.error);
    if (title.trim() === "") return setProblem("Say what to remind you about.");
    setProblem(null);
    void run(async () => {
      await request("POST", "/api/v1/reminders", { title: title.trim(), rule: built.rule, preview, clientKey: key.current });
      key.current = crypto.randomUUID();
      setTitle("");
    }, "Reminder set").then((okay) => {
      if (okay) onDone();
    });
  };

  return (
    <Card asChild>
      <form
        aria-label="Set a reminder"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor={`${id}-title`} className="text-caption text-ink-3">
          Remind me to
        </label>
        <Field id={`${id}-title`} label="Reminder" maxLength={120} value={title} placeholder="Review my week" onChange={(e) => setTitle(e.target.value)} className="w-full" />
        <Segmented label="Repeat" options={REPEATS} value={repeat} onValueChange={(next) => isRepeat(next) && setRepeat(next)} />
        <div className="grid grid-cols-2 gap-3 max-sheet:grid-cols-1">
          {repeat === "once" ? (
            <label htmlFor={`${id}-date`} className="flex flex-col gap-1.5 text-caption text-ink-3">
              Date
              <Field id={`${id}-date`} label="Date" type="date" value={date} min={reminderDefaults('').date} onChange={(e) => setDate(e.target.value)} />
            </label>
          ) : null}
          {repeat === "monthly" ? (
            <label htmlFor={`${id}-day`} className="flex flex-col gap-1.5 text-caption text-ink-3">
              Day of the month
              <Field id={`${id}-day`} label="Day of the month" type="number" min={1} max={31} value={String(day)} onChange={(e) => setDay(Number(e.target.value))} />
            </label>
          ) : null}
          <label htmlFor={`${id}-time`} className="flex flex-col gap-1.5 text-caption text-ink-3">
            Time
            <Field id={`${id}-time`} label="Time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        {repeat === "weekly" ? (
          <div role="group" aria-label="Days" className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((name, index) => (
              <Button key={name} type="button" size="xs" variant={days.includes(index) ? "primary" : "secondary"} aria-pressed={days.includes(index)} onClick={() => setDays((was) => (was.includes(index) ? was.filter((d) => d !== index) : [...was, index]))}>
                {name}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-3">
          <span className="text-label text-ink-2">Show the reminder on the lock screen</span>
          <Switch label="Show the reminder on the lock screen" checked={preview} onCheckedChange={setPreview} />
        </div>
        {problem ? <p role="alert" className="text-label text-attention-text">{problem}</p> : null}
        <div>
          <Button type="submit" variant="primary" size="sm" loading={busy}>
            Set reminder
          </Button>
        </div>
      </form>
    </Card>
  );
}

const STATUS = { active: "On", done: "Done", cancelled: "Cancelled", paused: "Paused", proposed: "Suggested", declined: "Declined" } as const;
const STATUS_TONE: Readonly<Record<Automation["status"], Tone>> = { active: "emerald", done: "neutral", cancelled: "neutral", paused: "neutral", proposed: "amber", declined: "neutral" };

function ReminderRow({ reminder, reload }: { reminder: Automation; reload: () => Promise<void> }) {
  const { busy, run } = useAction(reload);
  const active = reminder.status === "active";
  return (
    <li id={reminderDomId(reminder.id)} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 items-start gap-3">
        <JewelTile tone="amber" size="md">
          <ClockIcon filled />
        </JewelTile>
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-section text-ink">{reminder.title}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-caption text-ink-3 tabular-nums">
            {reminder.ruleText ? <ToneTag size="xs" tone="amber">{reminder.ruleText}</ToneTag> : null}
            {active ? <ToneTag size="xs" tone="emerald">{`next ${formatWhen(reminder.nextDueAt)}`}</ToneTag> : null}
            {!active && reminder.lastFiredAt ? <span>last {formatWhen(reminder.lastFiredAt)}</span> : null}
          </p>
        </div>
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-2">
        <ToneTag tone={STATUS_TONE[reminder.status]} dot>{STATUS[reminder.status]}</ToneTag>
        {active ? (
          <Button variant="ghost" size="xs" disabled={busy} onClick={() => void run(() => request("DELETE", `/api/v1/reminders/${reminder.id}`), "Reminder cancelled")}>
            Cancel
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** Rules a responsibility owns. Read only here: they change with the agreement, and end with it. */
function Owned({ responsibilities }: { responsibilities: readonly Responsibility[] }) {
  const owned = responsibilities.filter((r) => r.status === "active" || r.status === "paused").flatMap((r) => r.rules.map((rule) => ({ r, rule })));
  if (owned.length === 0) return <Well>No responsibility owns a rule right now.</Well>;
  return (
    <Rows>
      {owned.map(({ r, rule }) => (
        <li key={rule.id} className="flex items-start gap-3 px-4 py-3">
          <JewelTile tone="terra" size="md">
            <PulseIcon filled />
          </JewelTile>
          <div className="min-w-0">
            <p className="text-section text-ink">{rule.title}</p>
            <p className="mt-0.5 text-label text-ink-3">{`${rule.ruleText ?? "When something changes"} · ${r.status === "paused" ? "paused with " : "part of "}“${r.terms.objective.slice(0, 60)}”`}</p>
          </div>
        </li>
      ))}
    </Rows>
  );
}

/** Reminders you set yourself, and the rules your responsibilities run on. */
export function AutomationsPanel({ stream, prompt = "" }: AutomationsPanelProps) {
  const reminders = usePolled(() => request<{ reminders: Automation[] }>("GET", "/api/v1/reminders").then((r) => r.reminders));
  const owned = usePolled(() => request<{ responsibilities: Responsibility[] }>("GET", "/api/v1/responsibilities").then((r) => r.responsibilities), 30_000);
  const reload = async () => {
    await Promise.all([reminders.reload(), owned.reload()]);
  };
  const { focus } = usePanelFocus();
  const named = focus.panel === "automations" ? focus.reminder : null;
  const found = named !== null && (reminders.data ?? []).some((r) => r.id === named);
  useReveal(found ? named : null, reminders.data !== null, () => elementOf(reminderDomId(named ?? ""), null));
  // Something typed in chat arrives filled in and open. Otherwise the form waits behind its button.
  const [filled] = useState(() => prompt || (typeof window === "undefined" ? "" : presetPrompt(window.location.search)));
  const [creating, setCreating] = useState(filled !== "");
  return (
    <div className="flex flex-col gap-8" data-stream={stream.stream}>
      <Section
        title="Reminders"
        description="One time or repeating. A reminder you set keeps running even when a responsibility ends."
        actions={
          <Button variant={creating ? "ghost" : "primary"} size="sm" {...(creating ? {} : { icon: <PlusIcon /> })} aria-expanded={creating} onClick={() => setCreating((was) => !was)}>
            {creating ? "Close form" : "New automation"}
          </Button>
        }
      >
        {named !== null && reminders.data !== null && !found ? <p role="status" className="text-label text-ink-2">That reminder is no longer listed.</p> : null}
        {creating ? <NewReminder prompt={filled} reload={reload} onDone={() => setCreating(false)} /> : null}
        {reminders.error ? <p role="alert" className="text-label text-attention-text">{reminders.error}</p> : null}
        {(reminders.data ?? []).length === 0 ? (
          <Well>No reminders yet.</Well>
        ) : (
          <div className={REVEALED}>
            <Rows>{(reminders.data ?? []).map((r) => <ReminderRow key={r.id} reminder={r} reload={reload} />)}</Rows>
          </div>
        )}
      </Section>
      <Section title="Rules from responsibilities" description="These run only while their responsibility is active, and stop with it.">
        <Owned responsibilities={owned.data ?? []} />
      </Section>
    </div>
  );
}
