import { Button, Field, Segmented } from "@liberty/ds";
import { useId, useState } from "react";
import type { NotifyPreset, Terms } from "./wire";

const SOURCE_NAME: Readonly<Record<string, string>> = { "zitemaker.pipeline": "Zitemaker pipeline (read only)" };
const ACTION_NAME: Readonly<Record<string, string>> = {
  review_item: "Create review items",
  propose_follow_up: "Suggest follow-ups for you to approve",
  briefing: "Write briefings",
};

const List = ({ items }: { items: readonly string[] }) => (
  <ul className="flex flex-col gap-0.5 text-label text-ink-2">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
);

function Term({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 border-t border-line px-5 py-3 text-label max-sheet:grid-cols-1 max-sheet:gap-y-1 max-sheet:px-3.5">
      <dt className="text-ink-3">{name}</dt>
      <dd className="min-w-0 text-ink-2">{children}</dd>
    </div>
  );
}

/** What the owner is agreeing to, in plain words: the goal, what it may read and do, its limits and its rules. */
export function AgreementDetails({ terms }: { terms: Terms }) {
  const { limits } = terms;
  return (
    <dl>
      <Term name="Goal">{terms.objective}</Term>
      <Term name="May read">
        <List items={terms.scopes.sources.map((s) => SOURCE_NAME[s] ?? s)} />
      </Term>
      <Term name="May do">
        <List items={terms.scopes.actions.map((a) => ACTION_NAME[a] ?? a)} />
      </Term>
      <Term name="Daily limits">{`${String(limits.checksPerDay)} reads · ${String(limits.notificationsPerDay)} alerts · ${String(limits.followUpsPerDay)} follow-ups`}</Term>
      <Term name="Alerts">{terms.notify.preset === "quiet" ? "Quiet: everything waits for a briefing" : terms.notify.preset === "proactive" ? "Proactive: leads and calls can alert you" : "Balanced: only decisions alert you"}</Term>
      <Term name="Asks you when">
        <List items={terms.helpWhen} />
      </Term>
      <Term name="Rules it owns">
        <List items={terms.rules.map((r) => r.title)} />
      </Term>
    </dl>
  );
}

const PRESETS = [
  { value: "quiet", label: "Quiet" },
  { value: "balanced", label: "Balanced" },
  { value: "proactive", label: "Proactive" },
] as const;
const isPreset = (v: string): v is NotifyPreset => PRESETS.some((p) => p.value === v);

function NumberField({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-caption text-ink-3">
        {label}
      </label>
      <Field
        id={id}
        label={label}
        type="number"
        inputMode="numeric"
        min={0}
        max={1000}
        value={String(value)}
        onChange={(event) => {
          onChange(Math.max(0, Math.min(1000, Math.trunc(Number(event.target.value) || 0))));
        }}
      />
    </div>
  );
}

/** Customize: the goal, the daily limits and how loud it may be. Wider limits still wait for a second OK. */
export function CustomizeForm({ terms, submitLabel, busy, onSubmit, onCancel }: { terms: Terms; submitLabel: string; busy: boolean; onSubmit: (terms: Terms) => void; onCancel: () => void }) {
  const id = useId();
  const [objective, setObjective] = useState(terms.objective);
  const [limits, setLimits] = useState(terms.limits);
  const [preset, setPreset] = useState<NotifyPreset>(terms.notify.preset);
  return (
    <form
      aria-label="Customize agreement"
      className="flex flex-col gap-4 border-t border-line px-5 py-4 max-sheet:px-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ ...terms, objective: objective.trim() || terms.objective, limits, notify: { ...terms.notify, preset } });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-goal`} className="text-caption text-ink-3">
          Goal
        </label>
        <Field id={`${id}-goal`} label="Goal" maxLength={400} value={objective} onChange={(event) => setObjective(event.target.value)} className="w-full" />
      </div>
      <div className="grid grid-cols-3 gap-3 max-sheet:grid-cols-1">
        <NumberField id={`${id}-reads`} label="Reads a day" value={limits.checksPerDay} onChange={(n) => setLimits({ ...limits, checksPerDay: n })} />
        <NumberField id={`${id}-alerts`} label="Alerts a day" value={limits.notificationsPerDay} onChange={(n) => setLimits({ ...limits, notificationsPerDay: n })} />
        <NumberField id={`${id}-follow`} label="Follow-ups a day" value={limits.followUpsPerDay} onChange={(n) => setLimits({ ...limits, followUpsPerDay: n })} />
      </div>
      <Segmented
        label="How loud"
        options={PRESETS}
        value={preset}
        onValueChange={(next) => {
          if (isPreset(next)) setPreset(next);
        }}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" size="sm" loading={busy}>
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
