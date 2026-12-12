import type { StreamRef } from "@liberty/domain";
import { Button, Card, Field, JewelTile, PlusIcon, SparkIcon, Switch, Textarea, ToneTag, WandIcon } from "@liberty/ds";
import type { Tone } from "@liberty/ds";
import { useState } from "react";
import { Rows, Section, Well } from "../parts";
import type { SkillsApi } from "./api";
import { bundleFileName, draftFromSuggestion, draftOf, emptyDraft, scopeSummary, skillState } from "./model";
import type { Skill, SkillDraft, SkillSelection, Suggestion, SuggestionReport } from "./model";
import { SkillEditor } from "./skill-editor";
import { useSkills } from "./use-skills";
import type { SkillsActions, SkillsState } from "./use-skills";

/** What the editor is open for: a new skill, an edit, or a skill started from a suggestion's evidence. */
interface EditorTarget {
  readonly existing: Skill | null;
  readonly draft: SkillDraft;
  readonly sources: readonly string[];
  readonly suggestion?: string;
  readonly lead?: string;
}

function saveFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function MatchList({ title, items, empty }: { readonly title: string; readonly items: SkillSelection["applied"]; readonly empty: string }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3">
      <p className="text-label text-ink">{title}</p>
      {items.length === 0 ? <p className="text-label text-ink-3">{empty}</p> : null}
      <ul className="flex flex-col gap-1">
        {items.map((m) => (
          <li key={m.id} className="text-body-sm text-ink-2">
            <span className="text-ink">{m.title}</span> · {m.why}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Which skills join this chat right now, and why each one that does not, does not. */
function PreviewSection({ selection, busy, onTry }: { readonly selection: SkillSelection | null; readonly busy: boolean; readonly onTry: (text: string) => void }) {
  const [trying, setTrying] = useState(false);
  const [text, setText] = useState("");
  return (
    <Section
      title="In this chat"
      description="Which skills would join a message here. Nothing is sent to the model."
      actions={<Button size="sm" variant="ghost" aria-expanded={trying} onClick={() => { setTrying((was) => !was); }}>Try a message</Button>}
    >
      {trying ? (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            onTry(text);
          }}
        >
          <Field label="A message to try" className="flex-1" placeholder="Draft outreach for the dentist" value={text} onChange={(e) => { setText(e.target.value); }} />
          <Button type="submit" disabled={busy}>Check</Button>
        </form>
      ) : null}
      {selection ? (
        <Card padding="none">
          <div className="divide-y divide-line">
            <MatchList title="Applies here" items={selection.applied} empty="No skill applies to this chat." />
            <MatchList title="Does not apply" items={selection.skipped} empty="Nothing was left out." />
          </div>
        </Card>
      ) : null}
    </Section>
  );
}

interface RowProps {
  readonly skill: Skill;
  readonly busy: boolean;
  readonly onEdit: () => void;
  readonly actions: SkillsActions;
}

const stateTag = (skill: Skill): { readonly tone: Tone; readonly word: string } => {
  if (skill.needsReview) return { tone: "amber", word: "Needs review" };
  return skill.enabled ? { tone: "emerald", word: "Active" } : { tone: "neutral", word: "Disabled" };
};

function SkillRow({ skill, busy, onEdit, actions }: RowProps) {
  const [confirming, setConfirming] = useState(false);
  const tag = stateTag(skill);
  const download = async () => {
    const text = await actions.exportBundle(skill);
    if (text) saveFile(bundleFileName(skill), text);
  };
  return (
    <li className="flex flex-col gap-2.5 px-4 py-3.5">
      <div className="flex items-start gap-3">
        <JewelTile tone="pink" size="md">
          <SparkIcon filled />
        </JewelTile>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-section text-ink">
            <span>{skill.title}</span>
            <ToneTag size="xs" tone={tag.tone} dot>{tag.word}</ToneTag>
          </p>
          <p className="text-caption text-ink-3">{skill.kind === "workflow" ? "Workflow" : "Correction"} · {skillState(skill)}</p>
          <p className="text-caption text-ink-3">Applies: {scopeSummary(skill.scope)}</p>
        </div>
        <Switch label={`Use ${skill.title}`} checked={skill.enabled} disabled={busy || skill.needsReview} onCheckedChange={(on) => void actions.setEnabled(skill, on)} />
      </div>
      {skill.summary ? <p className="text-body-sm text-ink-2">{skill.summary}</p> : null}
      <p className="rounded-row bg-sunken px-3 py-2.5 text-body-sm whitespace-pre-wrap text-ink-2">{skill.instructions}</p>
      {skill.needsReview ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-body-sm text-attention-text">
          <span>A message this was built from was forgotten. It stays off until you decide.</span>
          <Button size="xs" disabled={busy} onClick={() => void actions.review(skill, "keep")}>Keep it</Button>
          <Button size="xs" variant="danger" disabled={busy} onClick={() => void actions.review(skill, "delete")}>Delete it</Button>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="xs" onClick={onEdit}>Edit {skill.title}</Button>
        <Button size="xs" disabled={busy} onClick={() => void download()}>Export {skill.title}</Button>
        {confirming ? (
          <>
            <Button size="xs" variant="danger" disabled={busy} onClick={() => void actions.remove(skill)}>Delete for good</Button>
            <Button size="xs" variant="ghost" onClick={() => { setConfirming(false); }}>Keep</Button>
          </>
        ) : (
          <Button size="xs" variant="ghost" onClick={() => { setConfirming(true); }}>Delete {skill.title}</Button>
        )}
      </div>
    </li>
  );
}

function ImportForm({ busy, onImport, onDone }: { readonly busy: boolean; readonly onImport: (text: string) => Promise<boolean>; readonly onDone: () => void }) {
  const [text, setText] = useState("");
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <p className="text-label text-ink-3">A pasted skill lands switched off. It is plain text, so it cannot add a tool, connector, permission or schedule.</p>
        <Textarea label="Skill bundle" hideLabel rows={4} placeholder='{"format":"liberty.skill", …}' value={text} onChange={(e) => { setText(e.target.value); }} />
        <div>
          <Button variant="primary" size="sm" disabled={busy} onClick={() => void onImport(text).then((done) => { if (done) onDone(); })}>Import skill</Button>
        </div>
      </div>
    </Card>
  );
}

const CONFIDENCE: Readonly<Record<Suggestion["confidence"], string>> = { low: "Low confidence", medium: "Medium confidence", high: "High confidence" };

function SuggestionCard({ s, busy, onAccept, onDecline }: { readonly s: Suggestion; readonly busy: boolean; readonly onAccept: () => void; readonly onDecline: () => void }) {
  const what = s.proposes === "skill" ? "a skill" : `a ${s.cadence ?? "regular"} responsibility`;
  return (
    <Card asChild>
      <li className="flex flex-col gap-2.5">
        <div className="flex items-start gap-3">
          <JewelTile tone="violet" size="md">
            <WandIcon filled />
          </JewelTile>
          <div className="min-w-0 flex-1">
            <p className="text-section text-ink">{s.title}</p>
            <p className="text-caption text-ink-3">
              Proposes {what} · {CONFIDENCE[s.confidence]}
              {s.reason === "changed" ? " · Came back after new requests" : ""}
            </p>
          </div>
        </div>
        <p className="text-body-sm text-ink-2">{s.uncertainty}</p>
        <ul className="flex flex-col gap-1 rounded-row bg-sunken px-3 py-2.5" aria-label={`Evidence for ${s.title}`}>
          {s.evidence.map((e) => (
            <li key={e.ledgerId} className="text-label text-ink-3">
              {e.at.slice(0, 10)} · {e.excerpt}
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={busy} onClick={onAccept}>{s.proposes === "skill" ? "Write this skill" : "Review responsibility"}</Button>
          <Button size="sm" disabled={busy} onClick={onDecline}>Not now</Button>
        </div>
      </li>
    </Card>
  );
}

function SuggestionsSection({ report, autoMemory, busy, onAccept, onDecline, actions }: {
  readonly report: SuggestionReport | null;
  readonly autoMemory: boolean;
  readonly busy: boolean;
  readonly onAccept: (s: Suggestion) => void;
  readonly onDecline: (s: Suggestion) => void;
  readonly actions: SkillsActions;
}) {
  const state = report?.state ?? "off";
  return (
    <Section title="Suggestions" description="Found by counting your own repeated requests. No model reads them, and nothing happens until you accept.">
      {!autoMemory || state === "off" ? <Well>Automatic memory is off, so nothing is inferred from what you say. Turn it on in Settings to see suggestions.</Well> : null}
      {state === "paused" ? <PausedNote until={report?.pausedUntil ?? null} busy={busy} onResume={() => void actions.resume()} /> : null}
      {state === "ready" && report ? <SuggestionList suggestions={report.suggestions} busy={busy} onAccept={onAccept} onDecline={onDecline} actions={actions} /> : null}
    </Section>
  );
}

function PausedNote({ until, busy, onResume }: { readonly until: string | null; readonly busy: boolean; readonly onResume: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <p className="text-body-sm text-ink-2">Paused{until ? ` until ${until.slice(0, 10)}` : " until you resume"}.</p>
      <Button size="sm" disabled={busy} onClick={onResume}>Resume suggestions</Button>
    </div>
  );
}

function SuggestionList({ suggestions, busy, onAccept, onDecline, actions }: {
  readonly suggestions: readonly Suggestion[];
  readonly busy: boolean;
  readonly onAccept: (s: Suggestion) => void;
  readonly onDecline: (s: Suggestion) => void;
  readonly actions: SkillsActions;
}) {
  return (
    <>
      {suggestions.length === 0 ? <Well>Nothing repeats enough to suggest yet.</Well> : null}
      <ul className="flex flex-col gap-3">
        {suggestions.map((s) => <SuggestionCard key={s.id} s={s} busy={busy} onAccept={() => { onAccept(s); }} onDecline={() => { onDecline(s); }} />)}
      </ul>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => void actions.pause(7)}>Pause for a week</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void actions.pause(null)}>Pause until I resume</Button>
      </div>
    </>
  );
}

function Status({ state, actions }: { readonly state: SkillsState; readonly actions: SkillsActions }) {
  return (
    <div aria-live="polite" className="flex flex-col items-start gap-2 empty:hidden">
      {state.error ? <p role="alert" className="text-body-sm text-attention-text">{state.error}</p> : null}
      {state.conflict ? (
        <Button size="sm" onClick={() => void actions.reload().then(actions.clearConflict)}>Reload the current version</Button>
      ) : null}
      {state.notice ? <p className="text-body-sm text-ink-2">{state.notice}</p> : null}
    </div>
  );
}

export interface SkillsPanelProps {
  readonly onResponsibility?: (prompt: string) => void;
  /** The chat this panel is for: which skills apply to it, and what a new skill is scoped to. */
  readonly stream: StreamRef;
  /** Tests pass their own calls; the app passes none. */
  readonly api?: SkillsApi;
}

/**
 * The owner's skills and corrections for one chat: what applies here and why, each skill's text, scope and
 * switch, import and export, and suggestions of repeated work with their evidence and an off or paused state.
 */
export function SkillsPanel({ stream, api, onResponsibility }: SkillsPanelProps) {
  const [state, actions] = useSkills(stream, api);
  const [target, setTarget] = useState<EditorTarget | null>(null);
  const [importing, setImporting] = useState(false);
  const open = (next: EditorTarget) => { setTarget(next); };
  const save = async (draft: SkillDraft) => {
    if (target && (await actions.save(draft, target.existing, target.sources, target.suggestion))) setTarget(null);
  };
  const accept = (s: Suggestion) => {
    if (s.proposes === "skill") open({ existing: null, draft: draftFromSuggestion(s, stream), sources: s.memberIds, suggestion: s.id, lead: `Write what Liber should do each time. Built from ${String(s.count)} of your messages.` });
    else void actions.answer(s.id, "accept").then(saved => { if (saved) onResponsibility?.(s.title); });
  };
  return (
    <section className="flex flex-col gap-8" aria-label="Skills">
      <Section
        title="Your skills"
        description="Ways of working, in plain text, that join the chats you choose."
        actions={
          <>
            <Button size="sm" variant="ghost" aria-expanded={importing} onClick={() => { setImporting((was) => !was); }}>Import</Button>
            <Button size="sm" variant="primary" icon={<PlusIcon />} onClick={() => { open({ existing: null, draft: emptyDraft(stream), sources: [] }); }}>New skill</Button>
          </>
        }
      >
        <Status state={state} actions={actions} />
        {target ? (
          <SkillEditor key={target.existing?.id ?? target.suggestion ?? "new"} initial={target.draft} existing={target.existing} lead={target.lead} busy={state.busy} onSave={(d) => void save(d)} onCancel={() => { setTarget(null); }} />
        ) : null}
        {importing ? <ImportForm busy={state.busy} onImport={actions.importText} onDone={() => { setImporting(false); }} /> : null}
        {state.loading ? <Well>Loading…</Well> : null}
        {!state.loading && state.skills.length === 0 ? <Well>No skills yet. Write one, or import one.</Well> : null}
        {state.skills.length > 0 ? (
          <Rows>
            {state.skills.map((skill) => (
              <SkillRow key={skill.id} skill={skill} busy={state.busy} actions={actions} onEdit={() => { open({ existing: skill, draft: draftOf(skill), sources: [] }); }} />
            ))}
          </Rows>
        ) : null}
      </Section>
      <PreviewSection selection={state.selection} busy={state.busy} onTry={(text) => void actions.preview(text)} />
      <SuggestionsSection report={state.report} autoMemory={state.autoMemory} busy={state.busy} actions={actions} onAccept={accept} onDecline={(s) => void actions.answer(s.id, "decline")} />
    </section>
  );
}
