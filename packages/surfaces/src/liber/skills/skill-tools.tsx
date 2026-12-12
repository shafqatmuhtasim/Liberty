import { Button, Card, Field, PlusIcon, Textarea } from "@liberty/ds";
import { useState } from "react";
import type { ReactNode } from "react";
import { Section, Well } from "../parts";
import type { SkillSelection, Suggestion, SuggestionReport } from "./model";
import type { SkillsActions } from "./use-skills";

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
function PreviewSection({
  selection,
  busy,
  onTry,
}: {
  readonly selection: SkillSelection | null;
  readonly busy: boolean;
  readonly onTry: (text: string) => void;
}) {
  const [trying, setTrying] = useState(false);
  const [text, setText] = useState("");
  return (
    <Section
      title="In this chat"
      description="Which skills would join a message here. Nothing is sent to the model."
      actions={
        <Button size="sm" variant="ghost" aria-expanded={trying} onClick={() => { setTrying((was) => !was); }}>
          Try a message
        </Button>
      }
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

function ImportBundleForm({
  busy,
  onImport,
  onDone,
}: {
  readonly busy: boolean;
  readonly onImport: (text: string) => Promise<boolean>;
  readonly onDone: () => void;
}) {
  const [text, setText] = useState("");
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <p className="text-label text-ink-3">A pasted skill lands switched off. It is plain text, so it cannot add a tool, connector, permission or schedule.</p>
        <Textarea label="Skill bundle" hideLabel rows={4} placeholder='{"format":"liberty.skill", …}' value={text} onChange={(e) => { setText(e.target.value); }} />
        <div>
          <Button variant="primary" size="sm" disabled={busy} onClick={() => void onImport(text).then((done) => { if (done) onDone(); })}>
            Import skill
          </Button>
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
          <Button size="sm" variant="primary" disabled={busy} onClick={onAccept}>
            {s.proposes === "skill" ? "Write this skill" : "Review responsibility"}
          </Button>
          <Button size="sm" disabled={busy} onClick={onDecline}>Not now</Button>
        </div>
      </li>
    </Card>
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

function SuggestionList({
  suggestions,
  busy,
  onAccept,
  onDecline,
  actions,
}: {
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
        {suggestions.map((s) => (
          <SuggestionCard key={s.id} s={s} busy={busy} onAccept={() => { onAccept(s); }} onDecline={() => { onDecline(s); }} />
        ))}
      </ul>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => void actions.pause(7)}>Pause for a week</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void actions.pause(null)}>Pause until I resume</Button>
      </div>
    </>
  );
}

function SuggestionsSection({
  report,
  autoMemory,
  busy,
  onAccept,
  onDecline,
  actions,
}: {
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

export interface SkillToolsProps {
  readonly selection: SkillSelection | null;
  readonly report: SuggestionReport | null;
  readonly autoMemory: boolean;
  readonly busy: boolean;
  readonly actions: SkillsActions;
  readonly editor: ReactNode;
  readonly onNewSkill: () => void;
  readonly onAcceptSuggestion: (suggestion: Suggestion) => void;
  readonly onTryMessage: (text: string) => void;
}

/**
 * Quiet secondary tools placed below the primary `Yours` and `Ready-made` grids:
 * manual `New skill` form (preserving E2E selectors), paste JSON bundle, chat matching preview, and suggestions.
 */
export function SkillTools({
  selection,
  report,
  autoMemory,
  busy,
  actions,
  editor,
  onNewSkill,
  onAcceptSuggestion,
  onTryMessage,
}: SkillToolsProps) {
  const [pasting, setPasting] = useState(false);
  return (
    <div className="mt-12 flex flex-col gap-8 border-t border-line pt-8">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="secondary" icon={<PlusIcon />} onClick={onNewSkill}>
            New skill
          </Button>
          <Button size="sm" variant="ghost" aria-expanded={pasting} onClick={() => { setPasting((was) => !was); }}>
            Paste JSON bundle
          </Button>
        </div>
        {editor}
        {pasting ? <ImportBundleForm busy={busy} onImport={actions.importText} onDone={() => { setPasting(false); }} /> : null}
      </div>
      <PreviewSection selection={selection} busy={busy} onTry={onTryMessage} />
      <SuggestionsSection
        report={report}
        autoMemory={autoMemory}
        busy={busy}
        actions={actions}
        onAccept={onAcceptSuggestion}
        onDecline={(s) => void actions.answer(s.id, "decline")}
      />
    </div>
  );
}
