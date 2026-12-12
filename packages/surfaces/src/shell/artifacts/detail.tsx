import { ARTIFACT_KIND_LABEL } from "@liberty/domain";
import { ArchiveIcon, Button, CopyIcon, Field, IconButton, Select, SparkIcon, Tabs, TrashIcon, UndoIcon, cn } from "@liberty/ds";
import { useCallback, useEffect, useState } from "react";
import { Empty, Tag } from "../parts";
import { download, draftRevision, exportPath, getArtifact, removeArtifact, resolveReview, saveArtifact, setArchived } from "./api";
import { chartPng, downloadChoices, printPdf } from "./download";
import type { EditResult } from "./editor";
import { Editor } from "./editor";
import { Files, type FileTools } from "./files";
import { History } from "./history";
import type { ArtifactWire } from "./model";
import { trustLine, when } from "./model";
import { PreviewFrame, SourceView } from "./preview";

type Tab = "preview" | "source" | "edit" | "history" | "files";

interface Pending {
  readonly title: string;
  readonly body: string;
  readonly baseRev: number;
}

const TABS = [
  { id: "preview", label: "Preview" },
  { id: "source", label: "Source" },
  { id: "edit", label: "Edit" },
  { id: "history", label: "History" },
  { id: "files", label: "Files" },
] as const;

const isTab = (v: string): v is Tab => TABS.some((t) => t.id === v);
const newKey = (): string => globalThis.crypto.randomUUID();

function Banners({ art, onKeep }: { art: ArtifactWire; onKeep: () => void }) {
  return (
    <>
      {art.needsReview ? (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xs bg-sunken px-3.5 py-2.5 text-label text-attention-text">
          <span className="min-w-0 flex-1">A message this was made from was forgotten. Keep this output or delete it.</span>
          <Button variant="secondary" size="xs" onClick={onKeep}>
            Keep it
          </Button>
        </div>
      ) : null}
      <p className="text-label text-ink-3">{trustLine(art.label, art.trust)}</p>
      {art.sources.length > 0 ? (
        <ul aria-label="Sources" className="flex flex-col gap-0.5 text-caption text-ink-3">
          {art.sources.map((s) => (
            <li key={s.url} className="truncate">
              <span className={cn(s.status === "read" ? "text-ink-2" : "text-attention-text")}>{s.status === "read" ? "Read" : s.status === "failed" ? "Could not be read" : "Not read"}</span>
              {" · "}
              {s.title || s.url}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function Revise({ art, onDraft }: { art: ArtifactWire; onDraft: (p: Pending) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async () => {
    setBusy(true);
    const res = await draftRevision(art.id, text);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setError(null);
    setOpen(false);
    setText("");
    onDraft({ title: res.value.draft.title, body: res.value.draft.body, baseRev: res.value.baseRev });
  };

  if (!open) {
    return (
      <Button
        variant="secondary"
        size="sm"
        icon={<SparkIcon />}
        onClick={() => {
          setOpen(true);
        }}
      >
        Ask Liber to revise
      </Button>
    );
  }
  return (
    <form
      className="flex w-full flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() !== "" && !busy) void ask();
      }}
    >
      <Field
        label="What should change"
        autoFocus
        maxLength={1500}
        value={text}
        placeholder="For example: add currency selection"
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="h-8 min-w-48 flex-1"
      />
      <Button type="submit" variant="primary" size="sm" loading={busy} disabled={text.trim() === ""}>
        Draft revision
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setOpen(false);
        }}
      >
        Cancel
      </Button>
      {error !== null ? <p role="alert" className="w-full text-label text-attention-text">{error}</p> : null}
    </form>
  );
}

export interface DetailProps {
  readonly fileTools?: FileTools;
  readonly id: string;
  /** Shows the mobile "Library" back button. Disabled inside Split View, which has its own Back to chat button. */
  readonly showBack?: boolean;
  readonly onClose: () => void;
  /** The list should reload: this output changed or went away. */
  readonly onChanged: () => void;
}

export function ArtifactDetail({ id, showBack = true, onClose, onChanged, fileTools }: DetailProps) {
  const [art, setArt] = useState<ArtifactWire | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("preview");
  const [pending, setPending] = useState<Pending | null>(null);
  const [conflict, setConflict] = useState<ArtifactWire | null>(null);
  const [baseRev, setBaseRev] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await getArtifact(id);
    if (res.ok) setArt(res.value.artifact);
    else setError(res.status === 404 ? "This output no longer exists." : res.error);
  }, [id]);

  useEffect(() => {
    setArt(null);
    setError(null);
    setPending(null);
    setConflict(null);
    setBaseRev(null);
    setTab("preview");
    void load();
  }, [load]);

  if (error !== null) return <div className="grid place-items-center p-8"><Empty title="Not found" line={error}><Button variant="secondary" size="sm" onClick={onClose}>Back to Library</Button></Empty></div>;
  if (art === null) return <p className="p-6 text-label text-ink-3">Loading.</p>;

  const adopt = (next: ArtifactWire) => {
    setArt(next);
    setPending(null);
    setConflict(null);
    setBaseRev(null);
    setTab("preview");
    onChanged();
  };

  const save = async (title: string, body: string): Promise<EditResult> => {
    const res = await saveArtifact(art.id, { expectedRev: baseRev ?? pending?.baseRev ?? art.headRev, title, body, author: pending ? "assistant" : "user", revisionKey: newKey() });
    if (res.ok) return adopt(res.value.artifact), { ok: true };
    if (res.status === 409 && res.head) {
      setConflict(res.head);
      return { ok: false, error: `This changed while you were editing (now revision ${String(res.head.headRev)}).` };
    }
    return { ok: false, error: res.error };
  };

  const pick = (id2: string) => {
    setNote(null);
    const choice = downloadChoices(art.kind).find((c) => c.id === id2);
    if (!choice) return;
    if (choice.id === "pdf") return printPdf(art.kind, art.title, art.body);
    if (choice.id === "png") return void chartPng(art.title, art.body).then(setNote);
    void download(exportPath(art.id, choice.id), `${art.title}.${choice.id}`).then(setNote);
  };

  return (
    <article aria-label={art.title} className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-5 scrollbar-quiet @max-room-narrow/horizon:px-4">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {showBack ? (
            <Button variant="ghost" size="xs" onClick={onClose} className="lg:hidden">
              Library
            </Button>
          ) : null}
          <h2 className="min-w-48 flex-1 truncate text-title text-ink">{art.title}</h2>
          <div className="flex shrink-0 items-center gap-1.5">
            <Select
              label="Download"
              size="sm"
              value=""
              onValueChange={pick}
              options={[{ value: "", label: "Download", disabled: true }, ...downloadChoices(art.kind).map((c) => ({ value: c.id, label: c.label }))]}
            />
            <IconButton
              label="Copy link"
              icon={<CopyIcon />}
              onClick={() => {
                void navigator.clipboard?.writeText(`${location.origin}${location.pathname}${art.link}`).then(() => setNote("Link copied."), () => setNote("The link could not be copied."));
              }}
            />
            <IconButton
              label={art.lifecycle === "live" ? "Archive" : "Restore from archive"}
              icon={art.lifecycle === "live" ? <ArchiveIcon /> : <UndoIcon />}
              onClick={() => {
                void setArchived(art.id, art.lifecycle === "live").then(() => load().then(onChanged));
              }}
            />
            <IconButton
              label="Delete"
              icon={<TrashIcon />}
              onClick={() => {
                if (!globalThis.confirm(`Delete “${art.title}” and its files for good?`)) return;
                void removeArtifact(art.id).then((res) => (res.ok ? (onChanged(), onClose()) : setNote(res.error)));
              }}
            />
          </div>
        </div>
        <p className="flex flex-wrap items-center gap-x-2 text-caption text-ink-3 tabular-nums">
          <Tag>{ARTIFACT_KIND_LABEL[art.kind]}</Tag>
          <span>Revision {art.headRev}</span>
          <span aria-hidden="true">·</span>
          <span>{when(art.updatedAt)}</span>
          {art.lifecycle === "archived" ? <Tag tone="attention">Archived</Tag> : null}
        </p>
        <Banners
          art={art}
          onKeep={() => {
            void resolveReview(art.id).then(() => load().then(onChanged));
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Revise
            art={art}
            onDraft={(p) => {
              setPending(p);
              setConflict(null);
              setBaseRev(null);
              setTab("edit");
            }}
          />
        </div>
        {note !== null ? <p role="status" className="text-label text-ink-2">{note}</p> : null}
      </header>

      <Tabs label="Output" value={tab} onValueChange={(v) => isTab(v) && setTab(v)} items={TABS} />

      {tab === "preview" ? <PreviewFrame kind={art.kind} title={art.title} body={art.body} label={art.label} version={`${art.id}:${String(art.headRev)}`} /> : null}
      {tab === "source" ? <SourceView body={art.body} /> : null}
      {tab === "edit" ? (
        <>
          {conflict ? (
            <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xs bg-sunken px-3.5 py-2.5 text-label text-attention-text">
              <span className="min-w-0 flex-1">Someone changed this output to revision {conflict.headRev}. Your words are still here.</span>
              <Button variant="secondary" size="xs" onClick={() => adopt(conflict)}>
                Discard mine
              </Button>
              <Button
                variant="secondary"
                size="xs"
                onClick={() => {
                  setBaseRev(conflict.headRev);
                  setConflict(null);
                }}
              >
                Put mine on top
              </Button>
            </div>
          ) : null}
          <Editor
            key={`${art.id}:${String(art.headRev)}:${pending ? "draft" : "edit"}`}
            kind={art.kind}
            initialTitle={pending?.title ?? art.title}
            initialBody={pending?.body ?? art.body}
            saveLabel={pending ? "Save Liber’s draft" : "Save"}
            notice={pending ? <p className="text-label text-ink-2">This is Liber’s draft. It is not saved until you save it, and the current version stays in history.</p> : undefined}
            onSave={save}
            {...(pending ? { onDiscard: () => setPending(null) } : {})}
          />
        </>
      ) : null}
      {tab === "history" ? <History art={art} onChanged={adopt} /> : null}
      {tab === "files" ? <Files key={art.id} art={art} tools={fileTools} onChanged={() => void load().then(onChanged)} /> : null}
    </article>
  );
}
