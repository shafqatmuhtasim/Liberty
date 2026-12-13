import type { JobSubmission, JobWrite } from "@liberty/client";
import type { ArtifactKind, StreamRef } from "@liberty/domain";
import { Button, Card, Select, Switch, Textarea, ToneTag } from "@liberty/ds";
import type { Tone } from "@liberty/ds";
import { createContext, useContext, useRef, useState } from "react";
import { panelLink } from "../../shell/links";
import { useJobsStore } from "../jobs/runtime";
import { spaceOfStream } from "../jobs/store";
import type { WorkspaceApi } from "./api";
import { STARTER_SCRIPT, canRun, failureWord, formatBytes, formatSeconds, newRunId, previewOf, problemsOf, stateHelp, stateWord, withFile } from "./model";
import type { KeptRun, Limits, RunFailure, RunInput, RunOutputFile, WorkspaceView } from "./model";
import { useWorkspace } from "./use-workspace";
import type { WorkspaceActions, WorkspaceState } from "./use-workspace";

function saveBlob(name: string, base64: string): void {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes]));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function Section({ title, hint, children }: { readonly title: string; readonly hint?: string; readonly children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div>
        <h3 className="text-section text-ink">{title}</h3>
        {hint ? <p className="text-label text-ink-3">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function LimitsLine({ limits }: { readonly limits: Limits }) {
  return (
    <p className="text-label text-ink-3">
      Each run: up to {formatSeconds(limits.wallMs)}, {String(limits.cpuSeconds)} s of CPU and {formatBytes(limits.memoryBytes)} of memory. Up to {String(limits.maxInputFiles)} files,{" "}
      {formatBytes(limits.maxInputBytes)} in, {String(limits.maxOutputFiles)} files and {formatBytes(limits.maxOutputBytes)} out. No network. One run at a time.
    </p>
  );
}

const STATE_TONE: Readonly<Record<WorkspaceView["capability"]["script"]["state"], Tone>> = {
  ready: "emerald",
  disabled: "neutral",
  unavailable: "red",
  untested: "amber",
};

function StatusSection({ state, actions }: { readonly state: WorkspaceState; readonly actions: WorkspaceActions }) {
  const view = state.view;
  const script = view?.capability.script;
  return (
    <section aria-label="Script runner">
      <Card variant="inset">
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="min-w-0 flex-1 text-section text-ink">Script runner</h3>
            {script ? <ToneTag tone={STATE_TONE[script.state]} dot>{stateWord(script.state)}</ToneTag> : null}
            <Button size="sm" loading={state.checking} onClick={() => void actions.refresh()}>Check again</Button>
          </div>
          {state.loadError ? <p role="alert" className="text-body-sm text-attention-text">{state.loadError}</p> : null}
          {script ? (
            <>
              <p className="text-body-sm text-ink">{stateHelp(script.state)}</p>
              {script.reason && script.state !== "ready" ? <p className="text-label text-ink-3">{script.reason}</p> : null}
              <p className="text-label text-ink-3">
                Page rendering: {stateWord(view.capability.render.state)}. It stays off here: a page is only rendered from an approved web fetch.
              </p>
              <LimitsLine limits={view.limits} />
            </>
          ) : state.loadError ? null : (
            <p className="text-body-sm text-ink-3">Checking the server…</p>
          )}
        </div>
      </Card>
    </section>
  );
}

function FileList({ files, onRemove }: { readonly files: readonly RunInput[]; readonly onRemove: (name: string) => void }) {
  if (files.length === 0) return <p className="text-label text-ink-3">No files yet. A script can run without any.</p>;
  return (
    <Card variant="inset" padding="none">
      <ul className="divide-y divide-line px-3" aria-label="Chosen files">
        {files.map((f) => (
          <li key={f.name} className="flex items-center justify-between gap-2 py-2 text-body-sm text-ink">
            <span className="min-w-0 break-all">{f.name} · {formatBytes(new TextEncoder().encode(f.content).length)}</span>
            <Button size="xs" variant="ghost" onClick={() => { onRemove(f.name); }}>Remove {f.name}</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

interface FormProps {
  readonly view: WorkspaceView | null;
  readonly running: boolean;
  readonly onRun: (script: string, inputs: readonly RunInput[]) => void;
  readonly onCancel: () => void;
}

function RunForm({ view, running, onRun, onCancel }: FormProps) {
  const [script, setScript] = useState(STARTER_SCRIPT);
  const [files, setFiles] = useState<readonly RunInput[]>([]);
  const [readError, setReadError] = useState<string | null>(null);
  const allowed = canRun(view);
  const problems = view ? problemsOf(script, files, view.limits) : [];
  const pick = async (list: FileList | null) => {
    setReadError(null);
    for (const file of Array.from(list ?? [])) {
      if (view && file.size > view.limits.maxInputBytes) {
        setReadError(`${file.name} is over ${formatBytes(view.limits.maxInputBytes)}`);
        continue;
      }
      const content = await file.text();
      setFiles((current) => withFile(current, { name: file.name, content }));
    }
  };
  return (
    <form
      className="flex flex-col gap-3"
      aria-label="Run a script"
      onSubmit={(event) => {
        event.preventDefault();
        if (allowed && problems.length === 0) onRun(script, files);
      }}
    >
      <label className="flex flex-col gap-1 text-label text-ink">
        Choose CSV or text files
        <input type="file" multiple accept=".csv,.txt,.tsv,.json,text/*" disabled={!allowed} onChange={(e) => void pick(e.target.files)} />
      </label>
      {readError ? <p role="alert" className="text-label text-attention-text">{readError}</p> : null}
      <FileList files={files} onRemove={(name) => { setFiles((current) => current.filter((f) => f.name !== name)); }} />
      <Textarea
        label="Script"
        hint="JavaScript. Reads /work/in, writes flat files to /work/out, and logs with console.log. It cannot reach the network, your other files or the server."
        rows={10}
        spellCheck={false}
        disabled={!allowed && !running}
        value={script}
        onChange={(e) => { setScript(e.target.value); }}
      />
      {problems.length > 0 && allowed ? (
        <ul className="list-disc ps-5 text-label text-attention-text" aria-live="polite">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={!allowed || problems.length > 0} loading={running}>Run script</Button>
        {running ? <Button onClick={onCancel}>Cancel run</Button> : null}
      </div>
    </form>
  );
}

const AttachFile = createContext<WorkspacePanelProps["attach"]>(undefined);

function AttachButton({ file }: { readonly file: RunOutputFile }) {
  const attach = useContext(AttachFile);
  const [status, setStatus] = useState<"ready" | "saving" | "saved">("ready");
  const [error, setError] = useState<string | null>(null);
  if (!attach) return null;
  async function save() {
    if (!attach || status !== "ready") return;
    setStatus("saving");
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    const failure = await attach(new File([bytes], file.name));
    setError(failure);
    setStatus(failure ? "ready" : "saved");
  }
  return <div>
    <Button size="xs" disabled={status !== "ready"} onClick={() => void save()}>
      {status === "saved" ? "Attached" : status === "saving" ? "Saving…" : "Attach to this output"}
    </Button>
    {error ? <p role="alert">{error}</p> : null}
  </div>;
}

function OutputFileRow({ file }: { readonly file: RunOutputFile }) {
  const preview = previewOf(file);
  return (
    <Card asChild variant="inset" padding="md">
      <li className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2.5">
          <span className="min-w-0 flex-1 text-body-sm break-all text-ink">{file.name} · {formatBytes(file.size)}</span>
          <Button size="xs" onClick={() => { saveBlob(file.name, file.base64); }}>Download {file.name}</Button>
        </div>
        <AttachButton file={file} />
        <p className="text-caption break-all text-ink-3">SHA-256 {file.sha256}</p>
        {preview !== null ? <pre className="max-h-48 overflow-auto text-label whitespace-pre-wrap text-ink-2">{preview}</pre> : null}
      </li>
    </Card>
  );
}

function Log({ title, text }: { readonly title: string; readonly text: string }) {
  if (text.trim() === "") return null;
  return (
    <div>
      <p className="text-label text-ink">{title}</p>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap text-label text-ink-2">{text}</pre>
    </div>
  );
}

function FailureNote({ failure, kept }: { readonly failure: RunFailure; readonly kept: KeptRun | null }) {
  return (
    <Card variant="inset" role="alert">
      <div className="flex flex-col items-start gap-1.5">
        <ToneTag tone="red">{failureWord(failure.code)}</ToneTag>
        <p className="text-label whitespace-pre-wrap text-ink-2">{failure.message}</p>
        {kept ? <p className="text-label text-ink-3">Your last good result is unchanged and still shown below.</p> : null}
      </div>
    </Card>
  );
}

function ResultSection({ failure, kept }: { readonly failure: RunFailure | null; readonly kept: KeptRun | null }) {
  if (!failure && !kept) return null;
  return (
    <Section title="Result">
      {failure ? <FailureNote failure={failure} kept={kept} /> : null}
      {kept ? (
        <div className="flex flex-col gap-3">
          <p className="text-label text-ink-3">
            Finished {kept.at.slice(0, 16).replace("T", " ")} · {formatSeconds(kept.result.durationMs)}
            {kept.inputs.length > 0 ? ` · from ${kept.inputs.join(", ")}` : ""}
          </p>
          <Log title="Log" text={kept.result.stdout} />
          <Log title="Errors" text={kept.result.stderr} />
          {kept.result.outputs.length === 0 ? <p className="text-body-sm text-ink-3">The script wrote no files.</p> : null}
          <ul className="flex flex-col gap-2" aria-label="Output files">
            {kept.result.outputs.map((f) => <OutputFileRow key={f.name + f.sha256} file={f} />)}
          </ul>
        </div>
      ) : null}
    </Section>
  );
}

export interface WorkspaceArtifactTarget {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly headRev: number;
  readonly lifecycle: "live" | "archived";
  readonly needsReview: boolean;
  readonly files: readonly { readonly id: string; readonly name: string; readonly size: number }[];
}

export interface WorkspacePanelProps {
  readonly attach?: (file: File) => Promise<string | null>;
  /** Current artifact context when opened inside an artifact's Files tab, for durable script jobs. */
  readonly artifact?: WorkspaceArtifactTarget;
  /** Conversation that owns queued durable script jobs. */
  readonly stream?: StreamRef;
  /** Tests override submission directly instead of wiring a full JobsProvider. */
  readonly onSubmitScriptJob?: (input: Omit<JobSubmission, "kind" | "spaceId">) => Promise<JobWrite>;
  /** Tests pass their own calls; the app passes none. */
  readonly api?: WorkspaceApi;
}

const DATA_FILE = /\.(csv|json)$/i;

export function ScriptJobSection({
  view,
  artifact,
  stream,
  onSubmit,
}: {
  readonly view: WorkspaceView | null;
  readonly artifact?: WorkspaceArtifactTarget | undefined;
  readonly stream: StreamRef;
  readonly onSubmit: (input: Omit<JobSubmission, "kind" | "spaceId">) => Promise<JobWrite>;
}) {
  const [selectedFileId, setSelectedFileId] = useState("");
  const [instruction, setInstruction] = useState("");
  const [reviseCurrent, setReviseCurrent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queuedJobId, setQueuedJobId] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);

  const allowed = canRun(view);
  const eligibleFiles = (artifact?.files ?? []).filter((file) => DATA_FILE.test(file.name));
  const activeFileId = eligibleFiles.some((file) => file.id === selectedFileId) ? selectedFileId : "";
  const canRevise =
    artifact !== undefined && artifact.lifecycle === "live" && !artifact.needsReview && (artifact.kind === "table" || artifact.kind === "document");
  const trimmed = instruction.trim();

  const submit = async () => {
    if (!allowed || !trimmed || submitting) return;
    setSubmitting(true);
    setError(null);
    setQueuedJobId(null);
    const clientMessageId = requestId.current ?? (requestId.current = newRunId());
    try {
      const write = await onSubmit({
        text: trimmed,
        stream,
        clientMessageId,
        ...(activeFileId && artifact ? { inputFile: { artifactId: artifact.id, fileId: activeFileId } } : {}),
        ...(canRevise && reviseCurrent && artifact ? { artifactId: artifact.id, expectedRevision: artifact.headRev } : {}),
      });
      requestId.current = newRunId();
      setInstruction("");
      setQueuedJobId(write.job.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not queue script job.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Section
      title="Queue a script job"
      hint="Describe the analysis you want. Liber writes a sandboxed script, runs it in the background, and saves a versioned table or document."
    >
      <form
        aria-label="Queue a script job"
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {eligibleFiles.length > 0 ? (
          <Select
            label="Input file"
            size="sm"
            value={activeFileId}
            disabled={!allowed}
            onValueChange={setSelectedFileId}
            options={[
              { value: "", label: "No input file" },
              ...eligibleFiles.map((file) => ({ value: file.id, label: `${file.name} (${formatBytes(file.size)})` })),
            ]}
          />
        ) : (
          <p className="text-caption text-ink-3">Attach a CSV or JSON file above to analyze it, or queue a script without an input file.</p>
        )}

        <Textarea
          label="What should the script produce"
          hint="Runs offline inside /work/in and /work/out as a durable Activity job."
          rows={3}
          maxLength={4000}
          disabled={!allowed || submitting}
          placeholder="For example: summarize monthly totals from the CSV as a clean comparison table"
          value={instruction}
          onChange={(event) => {
            setInstruction(event.target.value);
            if (error) setError(null);
          }}
        />

        {canRevise ? (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-label text-ink-2">Update this output as a new revision</p>
              <p className="text-caption text-ink-3 tabular-nums">Revises “{artifact.title}” from Rev {artifact.headRev} instead of creating a new output.</p>
            </div>
            <Switch
              label="Update this output as a new revision"
              checked={reviseCurrent}
              disabled={!allowed || submitting}
              onCheckedChange={setReviseCurrent}
            />
          </div>
        ) : null}

        {!allowed ? (
          <p className="text-caption text-ink-3">{view ? stateHelp(view.capability.script.state) : "Checking script runner availability…"}</p>
        ) : null}

        {error ? (
          <p role="alert" className="text-label text-attention-text">
            {error}
          </p>
        ) : null}

        {queuedJobId ? (
          <p role="status" className="flex flex-wrap items-center gap-2 text-label text-ink-2">
            <span>Script job queued.</span>
            <a href={panelLink("activity", queuedJobId)} className="text-ink underline decoration-line-2 underline-offset-2 hover-fine:decoration-ink">
              View in Activity
            </a>
          </p>
        ) : null}

        <div>
          <Button type="submit" variant="secondary" size="sm" disabled={!allowed || !trimmed} loading={submitting}>
            Queue script job
          </Button>
        </div>
      </form>
    </Section>
  );
}

/**
 * The Library's script runner: whether the server may run scripts at all and why not, the ceilings on a run,
 * a CSV and a script in, and the result out with checksums. A failed run never replaces the last good result.
 */
export function WorkspacePanel({ api, attach, artifact, stream, onSubmitScriptJob }: WorkspacePanelProps) {
  const [state, actions] = useWorkspace(api);
  const jobsStore = useJobsStore();
  const submitScript =
    onSubmitScriptJob ??
    ((input: Omit<JobSubmission, "kind" | "spaceId">) => jobsStore.submit({ ...input, kind: "script", spaceId: spaceOfStream(input.stream) }));

  return (
    <div className="flex flex-col gap-6" aria-label="Workspace">
      <h2 className="text-title text-ink">Workspace</h2>
      <StatusSection state={state} actions={actions} />
      {stream ? <ScriptJobSection view={state.view} artifact={artifact} stream={stream} onSubmit={submitScript} /> : null}
      <Section title="Run a script" hint="Process a spreadsheet or text file. Attach or download results before leaving this tab.">
        <RunForm view={state.view} running={state.running} onRun={(script, files) => void actions.run(script, files)} onCancel={() => void actions.cancel()} />
      </Section>
      <AttachFile.Provider value={attach}><ResultSection failure={state.failure} kept={state.kept} /></AttachFile.Provider>
    </div>
  );
}
