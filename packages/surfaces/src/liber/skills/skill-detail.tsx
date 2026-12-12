import type { StreamRef } from "@liberty/domain";
import { Button, IconScale, Switch, ToneTag } from "@liberty/ds";
import { useState } from "react";
import { useOptionalShell } from "../../shell/context";
import { useOptionalSplit } from "../../shell/split-context";
import { splitTabKey } from "../../shell/split-model";
import { useSystemStatus } from "../../shell/system";
import type { SkillsApi } from "./api";
import { catalogById, skillIcon } from "./catalog";
import type { CatalogSkill } from "./catalog";
import { buildCatalogDraft, liveConnectorIds, resolveCatalogAttribution, resolveSkillAttribution, useLiveSpaces } from "./catalog-scope";
import { bundleFileName, draftOf, scopeSummary, skillInChatDraft } from "./model";
import type { Skill, SkillDraft } from "./model";
import { SkillEditor } from "./skill-editor";
import { SkillAttributionBadge } from "./skill-tile";
import { useSkillsSession } from "./skills-runtime";
import type { SkillsActions, SkillsState } from "./use-skills";

function saveBundleFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function skillStatusTag(skill: Skill): { readonly tone: "amber" | "emerald" | "neutral"; readonly label: string; readonly dot: boolean } {
  if (skill.needsReview) return { tone: "amber", label: "Needs review", dot: true };
  if (skill.enabled) return { tone: "emerald", label: "Yours", dot: true };
  return { tone: "neutral", label: "Disabled", dot: false };
}

function ExtrasSection({ skill }: { readonly skill: Skill }) {
  if (skill.templates.length === 0 && skill.examples.length === 0) return null;
  return (
    <div className="flex flex-col gap-5">
      {skill.templates.length > 0 ? (
        <section className="flex flex-col gap-2" aria-label="Templates">
          <h2 className="text-subhead text-ink">Templates</h2>
          <ul className="flex flex-col gap-2">
            {skill.templates.map((t) => (
              <li key={t.name} className="rounded-row bg-sunken px-3.5 py-2.5">
                <p className="text-label text-ink">{t.name}</p>
                <p className="mt-1 text-body-sm whitespace-pre-wrap text-ink-2">{t.body}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {skill.examples.length > 0 ? (
        <section className="flex flex-col gap-2" aria-label="Examples">
          <h2 className="text-subhead text-ink">Examples</h2>
          <ul className="flex flex-col gap-2">
            {skill.examples.map((ex, index) => (
              <li key={String(index)} className="rounded-row bg-sunken px-3.5 py-2.5 text-body-sm text-ink-2">
                <p className="whitespace-pre-wrap">Input: {ex.input}</p>
                <p className="mt-1 whitespace-pre-wrap">Output: {ex.output}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function ConflictNotice({
  state,
  actions,
  onReload,
}: {
  readonly state: SkillsState;
  readonly actions: SkillsActions;
  readonly onReload?: () => void;
}) {
  if (!state.error && !state.conflict && !state.notice) return null;
  const reload = () => {
    void actions.reload().then(() => {
      actions.clearConflict();
      onReload?.();
    });
  };
  return (
    <div aria-live="polite" className="flex flex-col items-start gap-2">
      {state.error ? <p role="alert" className="text-body-sm text-attention-text">{state.error}</p> : null}
      {state.conflict ? (
        <Button size="sm" variant="secondary" onClick={reload}>
          Reload the current version
        </Button>
      ) : null}
      {state.notice ? <p className="text-body-sm text-ink-2">{state.notice}</p> : null}
    </div>
  );
}

const sameWriting = (a: Skill, b: Skill): boolean => JSON.stringify(draftOf(a)) === JSON.stringify(draftOf(b));

function InstalledDetail({
  skill,
  state,
  actions,
}: {
  readonly skill: Skill;
  readonly state: SkillsState;
  readonly actions: SkillsActions;
}) {
  const shell = useOptionalShell();
  const split = useOptionalSplit();
  const spaces = useLiveSpaces();
  const liveConnectors = liveConnectorIds(useSystemStatus());
  /** The version the open editor started from; null while reading. */
  const [base, setBase] = useState<Skill | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const Icon = skillIcon(skill);
  const status = skillStatusTag(skill);
  const attribution = resolveSkillAttribution(skill, spaces, liveConnectors);
  const where = scopeSummary(skill.scope);
  // With no Space or connector to show, the badge already says where it applies.
  const scopeShown = attribution.label.toLowerCase() === where.toLowerCase();

  const handleSave = async (draft: SkillDraft) => {
    if (!base) return;
    // A switch flip bumps the revision without touching the writing, so save over the newest one.
    // If the writing itself moved, keep the old revision and let the server refuse the overwrite.
    const updated = await actions.saveSkill(draft, sameWriting(skill, base) ? skill : base);
    if (!updated) return;
    setBase(null);
    if (updated.title !== skill.title) {
      split.openSplitTab({ kind: "skill", id: updated.id, source: "installed" }, updated.title);
    }
  };

  const handleExport = async () => {
    const text = await actions.exportBundle(skill);
    if (text) saveBundleFile(bundleFileName(skill), text);
  };

  const handleDelete = async () => {
    const ok = await actions.remove(skill);
    if (ok) split.closeSplitTab(splitTabKey({ kind: "skill", id: skill.id, source: "installed" }));
  };

  const handleReviewDelete = async () => {
    const out = await actions.review(skill, "delete");
    if (out === null) split.closeSplitTab(splitTabKey({ kind: "skill", id: skill.id, source: "installed" }));
  };

  return (
    <article aria-label={skill.title} className="mx-auto flex w-full max-w-160 flex-col gap-5 px-8 py-8 max-sheet:px-4 max-sheet:py-6">
      <header className="flex flex-col gap-2.5">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="inline-flex shrink-0 text-ink-2">
            <IconScale size={22}>
              <Icon />
            </IconScale>
          </span>
          <h1 className="min-w-0 flex-1 text-title text-ink">{skill.title}</h1>
          <Switch
            label={`Use ${skill.title}`}
            checked={skill.enabled}
            disabled={state.busy || skill.needsReview}
            onCheckedChange={(on) => void actions.setEnabled(skill, on)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-label text-ink-3">
          <ToneTag size="xs" tone={status.tone} dot={status.dot}>
            {status.label}
          </ToneTag>
          <SkillAttributionBadge attribution={attribution} />
          <span>
            {skill.kind === "workflow" ? "Workflow" : "Correction"}
            {scopeShown ? "" : ` · ${where}`}
          </span>
        </div>
      </header>

      {skill.needsReview ? (
        <div role="alert" className="flex flex-wrap items-center gap-2.5 rounded-card bg-sunken px-4 py-3 text-body-sm text-attention-text">
          <span className="min-w-0 flex-1">A message this was built from was forgotten. It stays off until you decide.</span>
          <Button size="xs" disabled={state.busy} onClick={() => void actions.review(skill, "keep")}>
            Keep it
          </Button>
          <Button size="xs" variant="danger" disabled={state.busy} onClick={() => void handleReviewDelete()}>
            Delete it
          </Button>
        </div>
      ) : null}

      <ConflictNotice
        state={state}
        actions={actions}
        onReload={() => {
          setBase(null);
        }}
      />

      {base ? (
        <SkillEditor
          key={`${base.id}:${String(base.revision)}`}
          bare
          initial={draftOf(base)}
          existing={base}
          busy={state.busy}
          onSave={(draft) => void handleSave(draft)}
          onCancel={() => {
            actions.clearConflict();
            setBase(null);
          }}
        />
      ) : (
        <>
          {skill.summary ? <p className="text-body text-ink-2">{skill.summary}</p> : null}

          <section className="flex flex-col gap-1.5" aria-label="What Liber follows">
            <h2 className="text-subhead text-ink">What Liber follows</h2>
            <p className="text-body whitespace-pre-wrap text-ink-2">{skill.instructions}</p>
          </section>

          <ExtrasSection skill={skill} />

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <Button
              variant="primary"
              size="md"
              disabled={!skill.enabled || skill.needsReview || state.busy}
              onClick={() => {
                void shell?.startChatWithDraft(skillInChatDraft(skill));
              }}
            >
              Use in a chat
            </Button>
            <Button
              variant="secondary"
              size="md"
              disabled={state.busy}
              onClick={() => {
                setBase(skill);
              }}
            >
              Edit
            </Button>
            <Button
              variant="secondary"
              size="md"
              disabled={state.busy}
              onClick={() => {
                void handleExport();
              }}
            >
              Export
            </Button>
            {confirmingDelete ? (
              <>
                <Button variant="danger" size="md" disabled={state.busy} onClick={() => void handleDelete()}>
                  Delete for good
                </Button>
                <Button variant="ghost" size="md" onClick={() => { setConfirmingDelete(false); }}>
                  Keep
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="md" disabled={state.busy} onClick={() => { setConfirmingDelete(true); }}>
                Delete
              </Button>
            )}
          </div>
        </>
      )}
    </article>
  );
}

function CatalogDetail({
  entry,
  state,
  actions,
}: {
  readonly entry: CatalogSkill;
  readonly state: SkillsState;
  readonly actions: SkillsActions;
}) {
  const split = useOptionalSplit();
  const spaces = useLiveSpaces();
  const liveConnectors = liveConnectorIds(useSystemStatus());
  const draft = buildCatalogDraft(entry, spaces, liveConnectors);
  const attribution = resolveCatalogAttribution(entry, spaces, liveConnectors);
  const Icon = entry.icon;

  const handleInstall = async () => {
    const installed = await actions.installCatalog(draft, entry.id);
    if (!installed) return;
    split.closeSplitTab(splitTabKey({ kind: "skill", id: entry.id, source: "catalog" }));
    split.openSplitTab({ kind: "skill", id: installed.id, source: "installed" }, installed.title);
  };

  return (
    <article aria-label={entry.title} className="mx-auto flex w-full max-w-160 flex-col gap-5 px-8 py-8 max-sheet:px-4 max-sheet:py-6">
      <header className="flex flex-col gap-2.5">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="inline-flex shrink-0 text-ink-2">
            <IconScale size={22}>
              <Icon />
            </IconScale>
          </span>
          <h1 className="min-w-0 flex-1 text-title text-ink">{entry.title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-label text-ink-3">
          <ToneTag size="xs" tone="neutral">
            Ready-made
          </ToneTag>
          <SkillAttributionBadge attribution={attribution} />
          <span className="first-letter:uppercase">{scopeSummary(draft.scope)}</span>
        </div>
      </header>

      <ConflictNotice state={state} actions={actions} />

      <p className="text-body text-ink-2">{entry.summary}</p>

      <section className="flex flex-col gap-1.5" aria-label="What Liber follows">
        <h2 className="text-subhead text-ink">What Liber follows</h2>
        <p className="text-body whitespace-pre-wrap text-ink-2">{entry.instructions}</p>
      </section>

      <div className="flex flex-wrap items-center gap-2 pt-2">
        <Button variant="primary" size="md" loading={state.busy} disabled={state.busy} onClick={() => void handleInstall()}>
          Add to Yours
        </Button>
      </div>
    </article>
  );
}

export interface SkillDetailProps {
  readonly id: string;
  readonly source: "installed" | "catalog";
  readonly stream: StreamRef;
  /** Optional API override for tests. */
  readonly api?: SkillsApi;
}

/** Split View detail pane for either an installed skill (`Yours`) or a ready-made catalog skill. */
export function SkillDetail({ id, source, stream, api }: SkillDetailProps) {
  const [state, actions] = useSkillsSession(stream, api);
  const split = useOptionalSplit();

  if (source === "catalog") {
    const entry = catalogById(id);
    if (!entry) {
      return (
        <div className="flex flex-col items-start gap-3 p-8">
          <p className="text-body-sm text-ink-2">This ready-made skill could not be found.</p>
          <Button size="sm" variant="secondary" onClick={() => split.closeSplitTab(splitTabKey({ kind: "skill", id, source }))}>
            Close
          </Button>
        </div>
      );
    }
    const already = state.skills.find((s) => s.catalogId === entry.id);
    if (already) return <InstalledDetail key={already.id} skill={already} state={state} actions={actions} />;
    return <CatalogDetail entry={entry} state={state} actions={actions} />;
  }

  const skill = state.skills.find((s) => s.id === id);
  if (!skill) {
    if (state.loading) return <p className="p-8 text-label text-ink-3">Loading…</p>;
    return (
      <div className="flex flex-col items-start gap-3 p-8">
        <p className="text-body-sm text-ink-2">This skill no longer exists.</p>
        <Button size="sm" variant="secondary" onClick={() => split.closeSplitTab(splitTabKey({ kind: "skill", id, source }))}>
          Close
        </Button>
      </div>
    );
  }
  return <InstalledDetail key={skill.id} skill={skill} state={state} actions={actions} />;
}
