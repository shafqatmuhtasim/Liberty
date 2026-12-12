import { Button, Card, Check, Field, Segmented, Switch, Textarea } from "@liberty/ds";
import { useState } from "react";
import { LIMITS, formatTopics, parseTopics, problemsOf } from "./model";
import type { Skill, SkillDraft, SkillExample, SkillKind, SkillScope, SkillTemplate, StreamKind } from "./model";

const STREAMS: readonly { readonly value: StreamKind; readonly label: string }[] = [
  { value: "companion", label: "Companion chat" },
  { value: "space", label: "Space chats" },
  { value: "thread", label: "Chats" },
];

const KINDS = [
  { value: "workflow", label: "Workflow" },
  { value: "correction", label: "Correction" },
] as const;

const move = <T,>(list: readonly T[], index: number, next: T | null): T[] => (next === null ? list.filter((_, i) => i !== index) : list.map((item, i) => (i === index ? next : item)));

function ScopeEditor({ scope, onChange }: { readonly scope: SkillScope; readonly onChange: (scope: SkillScope) => void }) {
  const [topics, setTopics] = useState(formatTopics(scope.topics));
  const toggleStream = (stream: StreamKind) =>
    onChange({ ...scope, streams: scope.streams.includes(stream) ? scope.streams.filter((s) => s !== stream) : [...scope.streams, stream] });
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-section text-ink">Where it applies</legend>
      <p className="text-label text-ink-3">A skill joins a chat only where every choice below matches. Nothing applies by omission.</p>
      <div className="flex items-center justify-between gap-3">
        <span className="text-body-sm text-ink">Everywhere</span>
        <Switch label="Apply in every chat" checked={scope.global} onCheckedChange={(global) => { onChange({ ...scope, global }); }} />
      </div>
      {scope.global ? null : (
        <>
          <div className="flex flex-wrap gap-4">
            {STREAMS.map((s) => (
              <div key={s.value} className="flex items-center gap-2 text-body-sm text-ink">
                <Check label={s.label} checked={scope.streams.includes(s.value)} onCheckedChange={() => { toggleStream(s.value); }} />
                <span aria-hidden="true">{s.label}</span>
              </div>
            ))}
          </div>
          <p className="text-label text-ink-3" aria-live="polite">
            {scope.spaceIds.length === 0 ? "Not limited to a space." : `Limited to ${String(scope.spaceIds.length)} space${scope.spaceIds.length === 1 ? "" : "s"}.`}
          </p>
          <Field
            label="Topics"
            placeholder="outreach, pricing"
            value={topics}
            onChange={(e) => {
              setTopics(e.target.value);
              onChange({ ...scope, topics: parseTopics(e.target.value) });
            }}
          />
          <p className="text-label text-ink-3">Separate with commas. Up to {LIMITS.topics} topics. The skill joins only when a recent message mentions one.</p>
        </>
      )}
    </fieldset>
  );
}

function TemplateRows({ templates, onChange }: { readonly templates: readonly SkillTemplate[]; readonly onChange: (templates: readonly SkillTemplate[]) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-section text-ink">Templates</p>
      {templates.map((t, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-row bg-sunken p-3">
          <Field label={`Template ${String(i + 1)} name`} placeholder="Intro email" value={t.name} onChange={(e) => { onChange(move(templates, i, { ...t, name: e.target.value })); }} />
          <Textarea label={`Template ${String(i + 1)} text`} hint="Use {{first_name}}-style slots for the parts you fill in." rows={3} value={t.body} onChange={(e) => { onChange(move(templates, i, { ...t, body: e.target.value })); }} />
          <Button size="xs" variant="ghost" onClick={() => { onChange(move(templates, i, null)); }}>Remove template {i + 1}</Button>
        </div>
      ))}
      {templates.length < LIMITS.templates ? (
        <Button size="sm" onClick={() => { onChange([...templates, { name: "", body: "" }]); }}>Add a template</Button>
      ) : null}
    </div>
  );
}

function ExampleRows({ examples, onChange }: { readonly examples: readonly SkillExample[]; readonly onChange: (examples: readonly SkillExample[]) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-section text-ink">Examples</p>
      {examples.map((x, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-row bg-sunken p-3">
          <Textarea label={`Example ${String(i + 1)} input`} rows={2} value={x.input} onChange={(e) => { onChange(move(examples, i, { ...x, input: e.target.value })); }} />
          <Textarea label={`Example ${String(i + 1)} output`} rows={2} value={x.output} onChange={(e) => { onChange(move(examples, i, { ...x, output: e.target.value })); }} />
          <Button size="xs" variant="ghost" onClick={() => { onChange(move(examples, i, null)); }}>Remove example {i + 1}</Button>
        </div>
      ))}
      {examples.length < LIMITS.examples ? (
        <Button size="sm" onClick={() => { onChange([...examples, { input: "", output: "" }]); }}>Add an example</Button>
      ) : null}
    </div>
  );
}

export interface SkillEditorProps {
  readonly initial: SkillDraft;
  /** The skill being edited; absent for a new one. */
  readonly existing: Skill | null;
  readonly busy: boolean;
  /** Why this form was opened, such as the suggestion it came from. */
  readonly lead?: string;
  /** Render the form without an outer Card wrapper (for nested panes or cards). */
  readonly bare?: boolean;
  readonly onSave: (draft: SkillDraft) => void;
  readonly onCancel: () => void;
}

/** One skill's writing, scope, templates and examples. Save waits for the same limits the server enforces. */
export function SkillEditor({ initial, existing, busy, lead, bare = false, onSave, onCancel }: SkillEditorProps) {
  const [draft, setDraft] = useState<SkillDraft>(initial);
  const set = (patch: Partial<SkillDraft>) => { setDraft((d) => ({ ...d, ...patch })); };
  const problems = problemsOf(draft);
  const form = (
    <form
      className="flex flex-col gap-4"
      aria-label={existing ? `Edit ${existing.title}` : "New skill"}
      onSubmit={(event) => {
        event.preventDefault();
        if (problems.length === 0 && !busy) onSave(draft);
      }}
    >
      {lead ? <p className="text-body-sm text-ink-2">{lead}</p> : null}
      <Segmented label="Kind" options={KINDS} value={draft.kind} onValueChange={(kind) => { set({ kind: kind as SkillKind }); }} />
      <Field label="Title" placeholder="Outreach length" maxLength={LIMITS.title + 20} value={draft.title} onChange={(e) => { set({ title: e.target.value }); }} />
      <Field label="Summary" placeholder="One line on what it does" value={draft.summary} onChange={(e) => { set({ summary: e.target.value }); }} />
      <Textarea
        label="Instructions"
        hint={`${String(draft.instructions.length)} / ${String(LIMITS.instructions)}. Plain text only: a skill cannot grant a tool, a connector, a permission or a schedule.`}
        rows={5}
        autoGrow
        value={draft.instructions}
        onChange={(e) => { set({ instructions: e.target.value }); }}
      />
      <ScopeEditor scope={draft.scope} onChange={(scope) => { set({ scope }); }} />
      <TemplateRows templates={draft.templates} onChange={(templates) => { set({ templates }); }} />
      <ExampleRows examples={draft.examples} onChange={(examples) => { set({ examples }); }} />
      {problems.length > 0 ? (
        <ul className="list-disc ps-5 text-label text-attention-text" aria-live="polite">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={problems.length > 0 || busy} loading={busy}>{existing ? "Save changes" : "Create skill"}</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
  return bare ? form : <Card asChild>{form}</Card>;
}
