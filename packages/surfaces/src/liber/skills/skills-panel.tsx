import type { StreamRef } from "@liberty/domain";
import { Button, IconButton, PlusIcon, Switch, ToneTag, UploadIcon } from "@liberty/ds";
import type { FileDropHandle } from "@liberty/ds";
import { useRef, useState } from "react";
import { useOptionalShell } from "../../shell/context";
import { useOptionalSplit } from "../../shell/split-context";
import { useSystemStatus } from "../../shell/system";
import { Well } from "../parts";
import type { SkillsApi } from "./api";
import { availableCatalogSkills, skillIcon } from "./catalog";
import type { CatalogSkill } from "./catalog";
import { buildCatalogDraft, liveConnectorIds, resolveCatalogAttribution, resolveSkillAttribution, useLiveSpaces } from "./catalog-scope";
import { createWithLiberDraft, draftFromSuggestion, emptyDraft } from "./model";
import type { SkillDraft, Suggestion } from "./model";
import { SkillEditor } from "./skill-editor";
import { SkillTile } from "./skill-tile";
import { SkillTools } from "./skill-tools";
import { SkillUploadDrop, readSkillUpload } from "./skill-upload";
import { useReloadSharedOnOpen, useSkillsSession } from "./skills-runtime";
import type { SkillsActions, SkillsState } from "./use-skills";

/** A new skill being written, typed from scratch or started from a suggestion. */
interface EditorTarget {
  readonly draft: SkillDraft;
  readonly sources: readonly string[];
  readonly suggestion?: string;
  readonly lead?: string;
}

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,var(--container-skill-card)),1fr))] gap-3.5";

/** The form opens far below the button that asked for it when a suggestion does the asking. */
const reveal = (node: HTMLElement | null) => {
  node?.scrollIntoView?.({ block: "nearest" });
};

function Status({ state, actions }: { readonly state: SkillsState; readonly actions: SkillsActions }) {
  return (
    <div aria-live="polite" className="flex flex-col items-start gap-2 empty:hidden">
      {state.error ? <p role="alert" className="text-body-sm text-attention-text">{state.error}</p> : null}
      {state.conflict ? (
        <Button size="sm" onClick={() => void actions.reload().then(actions.clearConflict)}>
          Reload the current version
        </Button>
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
 * Redesigned Skills page: `Yours` grid with live toggles and file upload dropzone,
 * `Ready-made` curated skills grid, `+ Create with Liber`, and quiet additional tools below.
 */
export function SkillsPanel({ stream, api, onResponsibility }: SkillsPanelProps) {
  const [state, actions] = useSkillsSession(stream, api);
  const shell = useOptionalShell();
  const split = useOptionalSplit();
  const spaces = useLiveSpaces();
  const systemStatus = useSystemStatus();
  const liveConnectors = liveConnectorIds(systemStatus);
  const pickerRef = useRef<FileDropHandle>(null);
  const [target, setTarget] = useState<EditorTarget | null>(null);
  useReloadSharedOnOpen(actions.reload, api);

  const saveEditor = async (draft: SkillDraft) => {
    if (target && (await actions.save(draft, null, target.sources, target.suggestion))) {
      setTarget(null);
    }
  };

  const acceptSuggestion = (s: Suggestion) => {
    if (s.proposes === "skill") {
      setTarget({
        draft: draftFromSuggestion(s, stream),
        sources: s.memberIds,
        suggestion: s.id,
        lead: `Write what Liber should do each time. Built from ${String(s.count)} of your messages.`,
      });
    } else {
      void actions.answer(s.id, "accept").then((saved) => {
        if (saved) onResponsibility?.(s.title);
      });
    }
  };

  const handleFile = async (file: File) => {
    const parsed = await readSkillUpload(file, stream);
    if (!parsed.ok) {
      actions.setError(parsed.why);
      return;
    }
    const imported = await actions.importBundle(parsed.bundle);
    if (imported) {
      split.openSplitTab({ kind: "skill", id: imported.id, source: "installed" }, imported.title);
    }
  };

  const handleInstallCatalog = async (entry: CatalogSkill, draft: SkillDraft) => {
    await actions.installCatalog(draft, entry.id);
  };

  const remainingCatalog = availableCatalogSkills(state.skills);

  const status = <Status state={state} actions={actions} />;
  // While the form is open, a refused save is reported beside it rather than at the top of the page.
  const editorElement = target ? (
    <div key={target.suggestion ?? "new"} ref={reveal} className="flex flex-col gap-3">
      {status}
      <SkillEditor
        initial={target.draft}
        existing={null}
        lead={target.lead}
        busy={state.busy}
        onSave={(d) => void saveEditor(d)}
        onCancel={() => {
          setTarget(null);
        }}
      />
    </div>
  ) : null;

  return (
    <section className="mx-auto flex w-full max-w-(--container-liber-page) min-w-0 flex-col px-12 pt-11 pb-20 max-sheet:px-4 max-sheet:pt-6" aria-label="Skills">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="me-auto text-title text-ink max-sheet:mb-2 max-sheet:w-full">Skills</h1>
        <Button
          size="sm"
          variant="secondary"
          icon={<UploadIcon />}
          disabled={state.busy}
          onClick={() => {
            pickerRef.current?.open();
          }}
        >
          Upload
        </Button>
        <Button
          size="sm"
          variant="primary"
          icon={<PlusIcon />}
          onClick={() => {
            void shell?.startChatWithDraft(createWithLiberDraft());
          }}
        >
          Create with Liber
        </Button>
      </header>
      <p className="mt-1 text-body text-ink-2 max-sheet:mt-3">Teach Liber how you like things done. Type / in a chat to use one.</p>

      {target ? null : <div className="mt-4 empty:hidden">{status}</div>}

      <section aria-label="Yours" className="mt-8">
        <h2 className="mb-3 text-section text-ink-3">Yours</h2>
        {state.loading && state.skills.length === 0 ? (
          <div className="mb-3">
            <Well>Loading…</Well>
          </div>
        ) : null}
        <div className={GRID}>
          {state.skills.map((skill) => {
            const Icon = skillIcon(skill);
            const attribution = resolveSkillAttribution(skill, spaces, liveConnectors);
            return (
              <SkillTile
                key={skill.id}
                icon={<Icon />}
                title={skill.title}
                description={skill.summary.trim() || skill.instructions}
                attribution={attribution}
                onOpen={() => {
                  split.openSplitTab({ kind: "skill", id: skill.id, source: "installed" }, skill.title);
                }}
                badge={skill.needsReview ? <ToneTag tone="amber" size="xs" dot>Needs review</ToneTag> : undefined}
                control={
                  <Switch
                    label={`Use ${skill.title}`}
                    checked={skill.enabled}
                    disabled={state.busy || skill.needsReview}
                    onCheckedChange={(on) => void actions.setEnabled(skill, on)}
                  />
                }
              />
            );
          })}
          <SkillUploadDrop
            pickerRef={pickerRef}
            disabled={state.busy}
            onFile={(file) => {
              void handleFile(file);
            }}
          />
        </div>
      </section>

      {remainingCatalog.length > 0 ? (
        <section aria-label="Ready-made" className="mt-8">
          <h2 className="mb-3 text-section text-ink-3">Ready-made</h2>
          <div className={GRID}>
            {remainingCatalog.map((entry) => {
              const draft = buildCatalogDraft(entry, spaces, liveConnectors);
              const attribution = resolveCatalogAttribution(entry, spaces, liveConnectors);
              const Icon = entry.icon;
              return (
                <SkillTile
                  key={entry.id}
                  icon={<Icon />}
                  title={entry.title}
                  description={entry.summary}
                  attribution={attribution}
                  onOpen={() => {
                    split.openSplitTab({ kind: "skill", id: entry.id, source: "catalog" }, entry.title);
                  }}
                  control={
                    <IconButton
                      size="sm"
                      shape="square"
                      label={`Add ${entry.title}`}
                      icon={<PlusIcon />}
                      disabled={state.busy}
                      onClick={() => {
                        void handleInstallCatalog(entry, draft);
                      }}
                    />
                  }
                />
              );
            })}
          </div>
        </section>
      ) : null}

      <SkillTools
        selection={state.selection}
        report={state.report}
        autoMemory={state.autoMemory}
        busy={state.busy}
        actions={actions}
        editor={editorElement}
        onNewSkill={() => {
          setTarget({ draft: emptyDraft(stream), sources: [] });
        }}
        onAcceptSuggestion={acceptSuggestion}
        onTryMessage={(text) => {
          void actions.preview(text, stream);
        }}
      />
    </section>
  );
}
