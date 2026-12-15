import { Button, Field, Segmented, Switch } from "@liberty/ds";
import { useId, useState } from "react";
import type { NotifyPreset, ProspectingTerms, Terms } from "./wire";

const SOURCE_NAME: Readonly<Record<string, string>> = {
  "zitemaker.pipeline": "Zitemaker pipeline (read only)",
  "workspace.brief": "Workspace tasks, calendar & notes (read only)",
  "calendar.upcoming": "Upcoming calendar events (read only)",
  "compiled.skill": "Approved instant shortcut ($0)",
  "inbox.cards": "Inbox & recent threads (read only)",
};
const ACTION_NAME: Readonly<Record<string, string>> = {
  queue_research: "Queue prospect research when leads run low",
  review_item: "Create review items",
  propose_follow_up: "Suggest follow-ups for you to approve",
  briefing: "Write briefings",
  routine_run: "Run quiet background routine",
  artifact_write: "Save updated brief to Library",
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
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 px-4 py-2.5 text-label max-sheet:grid-cols-1 max-sheet:gap-y-1">
      <dt className="text-ink-3">{name}</dt>
      <dd className="min-w-0 text-ink-2">{children}</dd>
    </div>
  );
}

function prospectingSummary(prospecting: ProspectingTerms | undefined, weeklyLimit: number | undefined): string {
  if (!prospecting?.enabled) return "Off";
  const weekly = weeklyLimit === undefined ? "" : ` · max ${String(weeklyLimit)}/week`;
  return `When active leads drop below ${String(prospecting.minActiveLeads)}: “${prospecting.query}” (up to ${String(prospecting.maxProspects)} prospects · ${String(prospecting.cooldownHours)}h cooldown${weekly})`;
}

/** What the owner is agreeing to, in plain words: the goal, what it may read and do, its limits and its rules. */
export function AgreementDetails({ terms }: { terms: Terms }) {
  const { limits } = terms;
  return (
    <dl className="divide-y divide-line border-t border-line">
      <Term name="Goal">{terms.objective}</Term>
      <Term name="May read">
        <List items={terms.scopes.sources.map((s) => SOURCE_NAME[s] ?? s)} />
      </Term>
      <Term name="May do">
        <List items={terms.scopes.actions.map((a) => ACTION_NAME[a] ?? a)} />
      </Term>
      <Term name="Daily limits">{`${String(limits.checksPerDay)} reads · ${String(limits.notificationsPerDay)} alerts · ${String(limits.followUpsPerDay)} follow-ups`}</Term>
      {terms.prospecting ? <Term name="Auto-prospecting">{prospectingSummary(terms.prospecting, limits.prospectRunsPerWeek)}</Term> : null}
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

function NumberField({
  id,
  label,
  value,
  min = 0,
  max = 1000,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (n: number) => void;
}) {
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
        min={min}
        max={max}
        value={String(value)}
        onChange={(event) => {
          onChange(Math.max(min, Math.min(max, Math.trunc(Number(event.target.value) || min))));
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
  const [prospectingEnabled, setProspectingEnabled] = useState(terms.prospecting?.enabled ?? false);
  const [query, setQuery] = useState(terms.prospecting?.query ?? "");
  const [minActiveLeads, setMinActiveLeads] = useState(terms.prospecting?.minActiveLeads ?? 5);
  const [maxProspects, setMaxProspects] = useState(terms.prospecting?.maxProspects ?? 10);
  const [cooldownHours, setCooldownHours] = useState(terms.prospecting?.cooldownHours ?? 48);
  const [prospectRunsPerWeek, setProspectRunsPerWeek] = useState(terms.limits.prospectRunsPerWeek ?? 2);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      aria-label="Customize agreement"
      className="flex flex-col gap-4 border-t border-line p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (prospectingEnabled) {
          const trimmedQuery = query.trim();
          if (!trimmedQuery) {
            setError("Enter a search query for auto-prospecting.");
            return;
          }
          const actions = [...new Set([...terms.scopes.actions, "queue_research"])];
          const nextLimits = { ...limits, prospectRunsPerWeek: Math.max(1, Math.min(7, prospectRunsPerWeek)) };
          onSubmit({
            ...terms,
            objective: objective.trim() || terms.objective,
            scopes: { ...terms.scopes, actions },
            limits: nextLimits,
            notify: { ...terms.notify, preset },
            prospecting: { enabled: true, query: trimmedQuery, minActiveLeads, maxProspects, cooldownHours },
          });
          return;
        }
        const { prospecting: _dropProspecting, ...restTerms } = terms;
        const { prospectRunsPerWeek: _dropWeekly, ...restLimits } = limits;
        onSubmit({
          ...restTerms,
          objective: objective.trim() || terms.objective,
          scopes: { ...terms.scopes, actions: terms.scopes.actions.filter((action) => action !== "queue_research") },
          limits: restLimits,
          notify: { ...terms.notify, preset },
        });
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
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-body-sm text-ink">Auto-prospecting</p>
            <p className="text-caption text-ink-3">
              Automatically queue research when active leads drop below your threshold. Never adds leads without your approval.
            </p>
          </div>
          <Switch
            label="Auto-prospecting"
            checked={prospectingEnabled}
            onCheckedChange={(on) => {
              setProspectingEnabled(on);
              setError(null);
            }}
          />
        </div>
        {prospectingEnabled ? (
          <>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-prospect-query`} className="text-caption text-ink-3">
                Search query
              </label>
              <Field
                id={`${id}-prospect-query`}
                label="Search query"
                maxLength={500}
                placeholder="e.g. Independent dental clinics in Austin without online booking"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  if (error) setError(null);
                }}
                className="w-full"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 max-sheet:grid-cols-1">
              <NumberField id={`${id}-min-leads`} label="Min active leads" min={1} max={50} value={minActiveLeads} onChange={setMinActiveLeads} />
              <NumberField id={`${id}-max-prospects`} label="Max prospects per run" min={1} max={15} value={maxProspects} onChange={setMaxProspects} />
              <NumberField id={`${id}-cooldown`} label="Cooldown (hours)" min={12} max={168} value={cooldownHours} onChange={setCooldownHours} />
              <NumberField id={`${id}-runs-week`} label="Runs per week" min={1} max={7} value={prospectRunsPerWeek} onChange={setProspectRunsPerWeek} />
            </div>
          </>
        ) : null}
        {error !== null ? (
          <p role="alert" className="text-label text-attention-text">
            {error}
          </p>
        ) : null}
      </div>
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
