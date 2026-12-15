import type { StreamRef } from "@liberty/domain";
import { Button, Card, ChatIcon, ChipButton, IconScale, NotePencilIcon, PlusIcon, Segmented, Switch, Textarea, ToneTag } from "@liberty/ds";
import type { ReactNode } from "react";
import { useState } from "react";
import { useOptionalShell } from "../../shell/context";
import { useOptionalSplit } from "../../shell/split-context";
import { splitTabKey } from "../../shell/split-model";
import { useSystemStatus } from "../../shell/system";
import type { SkillsApi } from "./api";
import { catalogById, skillIcon } from "./catalog";
import type { CatalogSkill } from "./catalog";
import { buildCatalogDraft, liveConnectorIds, resolveCatalogAttribution, resolveSkillAttribution, useLiveSpaces } from "./catalog-scope";
import type { SkillAttribution } from "./catalog-scope";
import { SKILL_PROGRAM_CAPABILITIES, bundleFileName, draftOf, skillInChatDraft } from "./model";
import type { CompiledSkillRunResult, Skill, SkillDraft, SkillProgramCapability, SkillProgramRuntime, SkillScope, StreamKind } from "./model";
import { SkillEditor } from "./skill-editor";
import { SkillMarkdown } from "./skill-markdown";
import { SkillAttributionBadge } from "./skill-tile";
import { useSkillsSession } from "./skills-runtime";
import type { SkillsActions, SkillsState } from "./use-skills";

const STREAM_NAMES: Readonly<Record<StreamKind, string>> = {
  companion: "Companion chat",
  space: "Space chats",
  thread: "Threads",
};

const ORIGIN_DETAIL: Readonly<Record<Skill["origin"], string | null>> = {
  owner: null,
  imported: "Imported",
  suggestion: "Suggested",
};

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

function formatUpdatedDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso.slice(0, 10);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

function formatAppliesTo(scope: SkillScope, attribution: SkillAttribution): string {
  if (scope.global) return "All chats";
  const parts = scope.streams.map((s) => STREAM_NAMES[s]);
  if (scope.spaceIds.length > 0 && attribution.kind !== "space") {
    parts.push(scope.spaceIds.length === 1 ? "1 space" : `${String(scope.spaceIds.length)} spaces`);
  }
  if (parts.length > 0) return parts.join(" · ");
  if (scope.topics.length > 0) return "Matching topics";
  return "Nowhere yet";
}

function FrontmatterRow({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5">
      <dt className="w-24 shrink-0 text-caption text-ink-3 max-sheet:w-20">{label}</dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-body-sm text-ink">{children}</dd>
    </div>
  );
}

interface SkillFrontmatterProps {
  readonly status: { readonly tone: "amber" | "emerald" | "neutral"; readonly label: string; readonly dot: boolean; readonly detail?: string | null };
  readonly attribution: SkillAttribution;
  readonly scope: SkillScope;
  readonly kindLabel: string;
  readonly updatedAt?: string;
  readonly revision?: number;
}

function SkillFrontmatter({ status, attribution, scope, kindLabel, updatedAt, revision }: SkillFrontmatterProps) {
  const scopeLabel = formatAppliesTo(scope, attribution);
  const showAttribution =
    attribution.kind === "space" ||
    attribution.kind === "connector" ||
    (attribution.kind === "area" && attribution.label.toLowerCase() !== scopeLabel.toLowerCase() && scopeLabel === "Matching topics");

  return (
    <dl className="divide-y divide-line border-y border-line" aria-label="Skill properties">
      <FrontmatterRow label="Status">
        <ToneTag size="xs" tone={status.tone} dot={status.dot}>
          {status.label}
        </ToneTag>
        {status.detail ? <span className="text-caption text-ink-3">{status.detail}</span> : null}
      </FrontmatterRow>

      <FrontmatterRow label="Applies to">
        {showAttribution ? <SkillAttributionBadge attribution={attribution} /> : null}
        {attribution.kind === "space" && scope.streams.length === 0 ? null : (
          <span className={showAttribution ? "text-ink-2" : "text-ink"}>
            {showAttribution ? `· ${scopeLabel}` : scopeLabel}
          </span>
        )}
      </FrontmatterRow>

      <FrontmatterRow label="Type">
        <span>{kindLabel}</span>
      </FrontmatterRow>

      {scope.topics.length > 0 ? (
        <FrontmatterRow label="Topics">
          <div className="flex flex-wrap items-center gap-1.5">
            {scope.topics.map((topic) => (
              <ToneTag key={topic} size="xs" tone="neutral">
                {topic}
              </ToneTag>
            ))}
          </div>
        </FrontmatterRow>
      ) : null}

      {updatedAt ? (
        <FrontmatterRow label="Updated">
          <time dateTime={updatedAt}>{formatUpdatedDate(updatedAt)}</time>
          {revision !== undefined ? <span className="text-caption text-ink-3 tabular-nums">v{revision}</span> : null}
        </FrontmatterRow>
      ) : null}
    </dl>
  );
}

function ExtrasSection({ skill }: { readonly skill: Skill }) {
  if (skill.templates.length === 0 && skill.examples.length === 0) return null;
  return (
    <>
      <hr className="border-0 border-t border-line" />
      <div className="flex flex-col gap-6">
        {skill.templates.length > 0 ? (
          <section className="flex flex-col gap-3" aria-label="Templates">
            <h2 className="text-title-sm text-ink">Templates</h2>
            <ul className="flex flex-col gap-3">
              {skill.templates.map((t) => (
                <li key={t.name} className="rounded-card bg-sunken px-4 py-3">
                  <p className="text-subhead text-ink">{t.name}</p>
                  <div className="mt-2">
                    <SkillMarkdown text={t.body} compact />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {skill.examples.length > 0 ? (
          <section className="flex flex-col gap-3" aria-label="Examples">
            <h2 className="text-title-sm text-ink">Examples</h2>
            <ul className="flex flex-col gap-3">
              {skill.examples.map((ex, index) => (
                <li key={String(index)} className="divide-y divide-line rounded-card bg-sunken px-4">
                  <div className="py-3">
                    <p className="mb-1 text-caption text-ink-3">Input</p>
                    <SkillMarkdown text={ex.input} compact />
                  </div>
                  <div className="py-3">
                    <p className="mb-1 text-caption text-ink-3">Output</p>
                    <SkillMarkdown text={ex.output} compact />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}

const capLabel = (id: SkillProgramCapability): string => SKILL_PROGRAM_CAPABILITIES.find((c) => c.id === id)?.label ?? id;

function CompiledProgramSection({
  skill,
  state,
  actions,
}: {
  readonly skill: Skill;
  readonly state: SkillsState;
  readonly actions: SkillsActions;
}) {
  const split = useOptionalSplit();
  const program = skill.program ?? null;
  const [editing, setEditing] = useState(false);
  const [runtime, setRuntime] = useState<SkillProgramRuntime>(program?.runtime ?? "node");
  const [script, setScript] = useState(program?.script ?? "");
  const [capabilities, setCapabilities] = useState<readonly SkillProgramCapability[]>(program?.capabilities ?? ["vfs.read"]);
  const [lastRun, setLastRun] = useState<CompiledSkillRunResult | null>(null);

  const startEdit = () => {
    setRuntime(program?.runtime ?? "node");
    setScript(program?.script ?? "");
    setCapabilities(program?.capabilities ?? ["vfs.read"]);
    setEditing(true);
  };

  const toggleCapability = (cap: SkillProgramCapability) => {
    setCapabilities((prev) => (prev.includes(cap) ? prev.filter((item) => item !== cap) : [...prev, cap]));
  };

  const handleSaveProgram = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!script.trim()) return;
    const saved = await actions.setProgram(skill, { runtime, script: script.trim(), capabilities });
    if (saved) setEditing(false);
  };

  const handleRun = async () => {
    const out = await actions.runProgram(skill);
    if (out) setLastRun(out);
  };

  const statusTone = program?.approved ? "emerald" : program ? "amber" : "neutral";
  const statusLabel = program?.approved ? "Ready · $0" : program ? "Needs approval" : "Not set up";

  return (
    <section aria-label="Instant shortcut" className="flex flex-col gap-3">
      <Card>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-title-sm text-ink">Instant shortcut ($0)</h2>
            <ToneTag size="xs" tone={statusTone} dot={Boolean(program?.approved)}>
              {statusLabel}
            </ToneTag>
          </div>

          {editing ? (
            <form className="flex flex-col gap-3.5" onSubmit={(event) => void handleSaveProgram(event)}>
              <div className="flex flex-col gap-1.5">
                <span className="text-caption text-ink-3">Runtime</span>
                <div>
                  <Segmented
                    label="Script runtime"
                    value={runtime}
                    options={[
                      { value: "node", label: "Node.js" },
                      { value: "python", label: "Python" },
                    ]}
                    onValueChange={(value) => {
                      if (value === "node" || value === "python") setRuntime(value);
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-caption text-ink-3">Allowed permissions</span>
                <div role="group" aria-label="Allowed permissions" className="flex flex-wrap gap-1.5">
                  {SKILL_PROGRAM_CAPABILITIES.map((cap) => {
                    const active = capabilities.includes(cap.id);
                    return (
                      <ChipButton
                        key={cap.id}
                        aria-pressed={active}
                        onClick={() => toggleCapability(cap.id)}
                      >
                        {cap.label}
                      </ChipButton>
                    );
                  })}
                </div>
              </div>

              <Textarea
                label="Shortcut script"
                rows={8}
                spellCheck={false}
                placeholder={runtime === "python" ? "print(lib.vfs.ls({'path': '/spaces'}))" : "console.log(await lib.vfs.ls({ path: '/spaces' }));"}
                value={script}
                onChange={(event) => setScript(event.target.value)}
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" variant="primary" size="sm" disabled={state.busy || !script.trim()}>
                  Save script
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={state.busy} onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : program ? (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <ToneTag size="xs" tone="neutral">
                  {program.runtime === "python" ? "Python" : "Node.js"}
                </ToneTag>
                {program.capabilities.map((cap) => (
                  <ToneTag key={cap} size="xs" tone="blue">
                    {capLabel(cap)}
                  </ToneTag>
                ))}
                {program.sha256 ? (
                  <span className="text-caption text-ink-3 tabular-nums">{program.sha256.slice(0, 10)}</span>
                ) : null}
              </div>

              <details className="rounded-row bg-sunken px-3 py-2">
                <summary className="cursor-pointer text-label text-ink-2">View script</summary>
                <pre className="mt-2 overflow-x-auto font-mono text-caption whitespace-pre-wrap text-ink-2">
                  {program.script}
                </pre>
              </details>

              <div className="flex flex-wrap items-center gap-2">
                {!program.approved ? (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={state.busy || skill.needsReview}
                    onClick={() => void actions.approveProgram(skill)}
                  >
                    Approve shortcut
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={state.busy || !skill.enabled || skill.needsReview}
                    onClick={() => void handleRun()}
                  >
                    Run now ($0)
                  </Button>
                )}
                <Button variant="secondary" size="sm" disabled={state.busy} onClick={startEdit}>
                  Edit script
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={state.busy}
                  onClick={() => {
                    setLastRun(null);
                    void actions.clearProgram(skill);
                  }}
                >
                  Remove script
                </Button>
              </div>

              {lastRun ? (
                <div aria-label="Last shortcut run" className="flex flex-col gap-2 rounded-row bg-sunken p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <ToneTag size="xs" tone={lastRun.ok ? "emerald" : "red"}>
                      {lastRun.ok ? "Succeeded" : "Failed"}
                    </ToneTag>
                    <span className="text-caption text-ink-2 tabular-nums">
                      {`${String(lastRun.durationMs)}ms · ${String(lastRun.llmCalls)} AI calls · exit ${String(lastRun.exitCode)}`}
                    </span>
                  </div>
                  {lastRun.error ? <p className="text-caption text-attention-text">{lastRun.error}</p> : null}
                  {lastRun.stdout.trim() ? (
                    <pre className="overflow-x-auto font-mono text-caption whitespace-pre-wrap text-ink-2">{lastRun.stdout}</pre>
                  ) : null}
                  {lastRun.stderr.trim() ? (
                    <pre className="overflow-x-auto font-mono text-caption whitespace-pre-wrap text-attention-text">{lastRun.stderr}</pre>
                  ) : null}
                  {lastRun.artifactsTouched.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {lastRun.artifactsTouched.map((artId) => (
                        <Button
                          key={artId}
                          variant="secondary"
                          size="xs"
                          onClick={() => split.openSplitTab({ kind: "artifact", id: artId }, "Artifact")}
                        >
                          {`Open artifact ${artId.slice(0, 8)}`}
                        </Button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <p className="text-label text-pretty text-ink-3">
                Attach a small Node.js or Python script to run this workflow in milliseconds with zero AI cost.
              </p>
              <Button variant="secondary" size="sm" disabled={state.busy} onClick={startEdit}>
                Attach script
              </Button>
            </div>
          )}
        </div>
      </Card>
    </section>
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
      {state.error ? (
        <p role="alert" className="text-body-sm text-attention-text">
          {state.error}
        </p>
      ) : null}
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
    <article aria-label={skill.title} className="mx-auto flex w-full max-w-160 min-w-0 flex-col gap-6 px-8 py-8 max-sheet:px-4 max-sheet:py-6">
      <header className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="inline-grid size-8 shrink-0 place-items-center rounded-row bg-sunken text-ink-2">
            <IconScale size={18}>
              <Icon />
            </IconScale>
          </span>
          <h1 className="min-w-0 flex-1 text-title text-ink">{skill.title}</h1>
          <div className="flex h-8 shrink-0 items-center">
            <Switch
              label={`Use ${skill.title}`}
              checked={skill.enabled}
              disabled={state.busy || skill.needsReview}
              onCheckedChange={(on) => void actions.setEnabled(skill, on)}
            />
          </div>
        </div>

        {skill.summary ? <p className="text-body text-pretty text-ink-2">{skill.summary}</p> : null}

        {base ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              icon={<ChatIcon />}
              disabled={!skill.enabled || skill.needsReview || state.busy}
              onClick={() => {
                void shell?.startChatWithDraft(skillInChatDraft(skill));
              }}
            >
              Use in a chat
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<NotePencilIcon />}
              disabled={state.busy}
              onClick={() => {
                setConfirmingDelete(false);
                setBase(skill);
              }}
            >
              Edit
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={state.busy}
              onClick={() => {
                void handleExport();
              }}
            >
              Export
            </Button>
            {confirmingDelete ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button variant="danger" size="sm" disabled={state.busy} onClick={() => void handleDelete()}>
                  Delete for good
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setConfirmingDelete(false);
                  }}
                >
                  Keep
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={state.busy}
                onClick={() => {
                  setConfirmingDelete(true);
                }}
              >
                Delete
              </Button>
            )}
          </div>
        )}

        {base ? null : (
          <SkillFrontmatter
            status={{ ...status, detail: ORIGIN_DETAIL[skill.origin] }}
            attribution={attribution}
            scope={skill.scope}
            kindLabel={skill.kind === "workflow" ? "Workflow" : "Correction"}
            updatedAt={skill.updatedAt}
            revision={skill.revision}
          />
        )}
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
          <section className="flex flex-col gap-3" aria-label="What Liber follows">
            <SkillMarkdown
              text={skill.instructions}
              empty={<p className="text-body-sm text-ink-3">No instructions written yet.</p>}
            />
          </section>

          <ExtrasSection skill={skill} />
          <CompiledProgramSection skill={skill} state={state} actions={actions} />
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
  const shell = useOptionalShell();
  const split = useOptionalSplit();
  const spaces = useLiveSpaces();
  const liveConnectors = liveConnectorIds(useSystemStatus());
  const draft = buildCatalogDraft(entry, spaces, liveConnectors);
  const attribution = resolveCatalogAttribution(entry, spaces, liveConnectors);
  const Icon = entry.icon;

  const installAndSwap = async (): Promise<Skill | null> => {
    const installed = await actions.installCatalog(draft, entry.id);
    if (!installed) return null;
    split.closeSplitTab(splitTabKey({ kind: "skill", id: entry.id, source: "catalog" }));
    split.openSplitTab({ kind: "skill", id: installed.id, source: "installed" }, installed.title);
    return installed;
  };

  const handleTryInChat = async () => {
    const installed = await installAndSwap();
    if (!installed) return;
    void shell?.startChatWithDraft(skillInChatDraft(installed));
  };

  return (
    <article aria-label={entry.title} className="mx-auto flex w-full max-w-160 min-w-0 flex-col gap-6 px-8 py-8 max-sheet:px-4 max-sheet:py-6">
      <header className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="inline-grid size-8 shrink-0 place-items-center rounded-row bg-sunken text-ink-2">
            <IconScale size={18}>
              <Icon />
            </IconScale>
          </span>
          <h1 className="min-w-0 flex-1 text-title text-ink">{entry.title}</h1>
        </div>

        <p className="text-body text-pretty text-ink-2">{entry.summary}</p>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            icon={<PlusIcon />}
            loading={state.busy}
            disabled={state.busy}
            onClick={() => void installAndSwap()}
          >
            Add to Yours
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<ChatIcon />}
            disabled={state.busy}
            onClick={() => void handleTryInChat()}
          >
            Try in a chat
          </Button>
        </div>

        <SkillFrontmatter
          status={{ tone: "neutral", label: "Ready-made", dot: false }}
          attribution={attribution}
          scope={draft.scope}
          kindLabel="Workflow"
        />
      </header>

      <ConflictNotice state={state} actions={actions} />

      <section className="flex flex-col gap-3" aria-label="What Liber follows">
        <SkillMarkdown text={entry.instructions} />
      </section>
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
