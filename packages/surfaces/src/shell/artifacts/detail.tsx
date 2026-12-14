import { ARTIFACT_KIND_LABEL } from "@liberty/domain";
import {
  ArchiveIcon,
  Button,
  ChevronDownIcon,
  CopyIcon,
  Field,
  IconButton,
  MoreIcon,
  NavItem,
  Popover,
  Select,
  SparkIcon,
  Tabs,
  TrashIcon,
  UndoIcon,
  cn,
} from "@liberty/ds";
import { useCallback, useEffect, useRef, useState } from "react";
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

function safeSourceUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function SourcesDisclosure({ art }: { readonly art: ArtifactWire }) {
  return (
    <div className="arrive flex flex-col gap-2 rounded-row bg-sunken px-3.5 py-2.5">
      <p className="text-caption text-ink-3">{trustLine(art.label, art.trust)}</p>
      <ul aria-label="Sources" className="flex flex-col gap-1 text-caption text-ink-3">
        {art.sources.map((s) => {
          const href = safeSourceUrl(s.url);
          const label = s.title || s.url;
          return (
            <li key={s.url} className="flex min-w-0 items-center gap-1.5">
              <span className={cn("shrink-0", s.status === "read" ? "text-ink-2" : "text-attention-text")}>
                {s.status === "read" ? "Read" : s.status === "failed" ? "Could not be read" : "Not read"}
              </span>
              <span aria-hidden="true" className="shrink-0">
                ·
              </span>
              {href ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                  referrerPolicy="no-referrer"
                  className="min-w-0 truncate text-ink-2 underline decoration-line-2 underline-offset-2 transition-[text-decoration-color,color] duration-hover ease-out hover-fine:text-ink hover-fine:decoration-ink"
                >
                  {label}
                </a>
              ) : (
                <span className="min-w-0 truncate">{label}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ReviseForm({
  art,
  onCancel,
  onDraft,
  onConflict,
}: {
  readonly art: ArtifactWire;
  readonly onCancel: () => void;
  readonly onDraft: (p: Pending) => void;
  readonly onConflict?: (head: ArtifactWire) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState<{ readonly atRev: number; readonly head: ArtifactWire } | null>(null);

  const staleHead = stale && stale.atRev === art.headRev ? stale.head : null;

  const ask = async () => {
    setBusy(true);
    const res = await draftRevision(art.id, text, art.headRev);
    setBusy(false);
    if (!res.ok) {
      if (res.status === 409) {
        if (res.head) {
          setStale({ atRev: art.headRev, head: res.head });
          setError(null);
        } else {
          setError("This output changed on another screen. Reload before revising.");
        }
        return;
      }
      setStale(null);
      setError(res.error);
      return;
    }
    setError(null);
    setStale(null);
    setText("");
    onDraft({ title: res.value.draft.title, body: res.value.draft.body, baseRev: res.value.baseRev });
  };

  return (
    <form
      className="arrive flex w-full flex-wrap items-center gap-2 pt-1"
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
      <Button variant="ghost" size="sm" onClick={onCancel}>
        Cancel
      </Button>
      {staleHead !== null ? (
        <div role="alert" className="flex w-full flex-wrap items-center gap-2 text-label text-attention-text">
          <span className="min-w-0 flex-1">Someone updated this output to revision {staleHead.headRev}. Reload it before drafting your revision.</span>
          {onConflict ? (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => {
                setStale(null);
                setError(null);
                onConflict(staleHead);
              }}
            >
              Reload revision {staleHead.headRev}
            </Button>
          ) : null}
        </div>
      ) : null}
      {error !== null ? (
        <p role="alert" className="w-full text-label text-attention-text">
          {error}
        </p>
      ) : null}
    </form>
  );
}

function MoreMenu({
  art,
  onNote,
  onReload,
  onDeleted,
}: {
  readonly art: ArtifactWire;
  readonly onNote: (msg: string | null) => void;
  readonly onReload: () => Promise<void>;
  readonly onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
  };

  return (
    <Popover
      label="More actions"
      side="bottom"
      align="end"
      size="sm"
      open={open}
      onOpenChange={setOpen}
      trigger={<IconButton label="More actions" icon={<MoreIcon />} size="md" shape="square" />}
    >
      <div className="flex flex-col">
        <NavItem
          label="Copy link"
          surface="raised"
          icon={<CopyIcon />}
          onClick={() => {
            close();
            void navigator.clipboard?.writeText(`${location.origin}${location.pathname}${art.link}`).then(
              () => onNote("Link copied."),
              () => onNote("The link could not be copied."),
            );
          }}
        />
        <NavItem
          label={art.lifecycle === "live" ? "Archive" : "Restore from archive"}
          surface="raised"
          icon={art.lifecycle === "live" ? <ArchiveIcon /> : <UndoIcon />}
          onClick={() => {
            close();
            void setArchived(art.id, art.lifecycle === "live").then(onReload);
          }}
        />
        <div aria-hidden="true" className="mx-2.5 my-1.5 h-px bg-line" />
        <NavItem
          label="Delete"
          surface="raised"
          icon={<TrashIcon />}
          onClick={() => {
            close();
            if (!globalThis.confirm(`Delete “${art.title}” and its files for good?`)) return;
            void removeArtifact(art.id).then((res) => (res.ok ? onDeleted() : onNote(res.error)));
          }}
        />
      </div>
    </Popover>
  );
}

export interface DetailProps {
  readonly fileTools?: FileTools;
  readonly id: string;
  readonly refreshKey?: number;
  readonly onLoaded?: (art: ArtifactWire) => void;
  /** Shows the mobile "Library" back button. Disabled inside Split View, which has its own Back to chat button. */
  readonly showBack?: boolean;
  readonly onClose: () => void;
  /** The list should reload: this output changed or went away. */
  readonly onChanged: () => void;
}

export function ArtifactDetail({ id, refreshKey = 0, onLoaded, showBack = true, onClose, onChanged, fileTools }: DetailProps) {
  const [art, setArt] = useState<ArtifactWire | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadedIdRef = useRef<string | null>(null);
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  const load = useCallback(async () => {
    const res = await getArtifact(id);
    if (res.ok) {
      loadedIdRef.current = id;
      setError(null);
      setArt(res.value.artifact);
      onLoadedRef.current?.(res.value.artifact);
    } else {
      setError(res.status === 404 ? "This output no longer exists." : res.error);
    }
  }, [id]);

  useEffect(() => {
    if (loadedIdRef.current !== id) {
      setArt(null);
      setError(null);
    }
    void load();
  }, [id, refreshKey, load]);

  if (error !== null) {
    return (
      <div className="grid place-items-center p-8">
        <Empty title="Not found" line={error}>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Back to Library
          </Button>
        </Empty>
      </div>
    );
  }
  if (art === null) return <p className="p-6 text-label text-ink-3">Loading.</p>;

  return <ArtifactDetailLoaded key={art.id} initial={art} showBack={showBack} onClose={onClose} onChanged={onChanged} fileTools={fileTools} />;
}

export interface DetailLoadedProps extends Omit<DetailProps, "id"> {
  readonly initial: ArtifactWire;
}

/** Loaded artifact view, split out so state resets cleanly per artifact and renders deterministically in tests. */
export function ArtifactDetailLoaded({ initial, showBack = true, onClose, onChanged, fileTools }: DetailLoadedProps) {
  const [art, setArt] = useState<ArtifactWire>(initial);
  useEffect(() => {
    setArt(initial);
  }, [initial]);
  const [tab, setTab] = useState<Tab>("preview");
  const [pending, setPending] = useState<Pending | null>(null);
  const [conflict, setConflict] = useState<ArtifactWire | null>(null);
  const [baseRev, setBaseRev] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [reviseOpen, setReviseOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const reload = useCallback(async () => {
    const res = await getArtifact(art.id);
    if (res.ok) setArt(res.value.artifact);
  }, [art.id]);

  const adopt = (next: ArtifactWire) => {
    setArt(next);
    setPending(null);
    setConflict(null);
    setBaseRev(null);
    setTab("preview");
    onChanged();
  };

  const save = async (title: string, body: string): Promise<EditResult> => {
    const res = await saveArtifact(art.id, {
      expectedRev: baseRev ?? pending?.baseRev ?? art.headRev,
      title,
      body,
      author: pending ? "assistant" : "user",
      revisionKey: newKey(),
    });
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

  const unreadCount = art.sources.filter((s) => s.status !== "read").length;

  return (
    <article aria-label={art.title} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-6 py-6 scrollbar-quiet @max-room-narrow/horizon:px-4 @max-room-narrow/horizon:py-4">
      <header className="flex flex-col gap-2.5 pb-4">
        {showBack ? (
          <Button variant="ghost" size="xs" onClick={onClose} className="-ms-2 self-start lg:hidden">
            Library
          </Button>
        ) : null}

        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2.5">
          <h2 className="min-w-52 flex-1 text-title text-pretty text-ink">{art.title}</h2>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              icon={<SparkIcon />}
              aria-label="Ask Liber to revise"
              aria-expanded={reviseOpen}
              onClick={() => {
                setReviseOpen((v) => !v);
              }}
            >
              Revise
            </Button>
            <Select
              label="Download"
              size="sm"
              value=""
              onValueChange={pick}
              options={[{ value: "", label: "Download", disabled: true }, ...downloadChoices(art.kind).map((c) => ({ value: c.id, label: c.label }))]}
            />
            <MoreMenu
              art={art}
              onNote={setNote}
              onReload={() => reload().then(onChanged)}
              onDeleted={() => {
                onChanged();
                onClose();
              }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-caption text-ink-3 tabular-nums">
          <span>{ARTIFACT_KIND_LABEL[art.kind]}</span>
          <span aria-hidden="true">·</span>
          <span>Rev {art.headRev}</span>
          <span aria-hidden="true">·</span>
          <span>{when(art.updatedAt)}</span>
          {art.lifecycle === "archived" ? (
            <>
              <span aria-hidden="true">·</span>
              <Tag tone="attention">Archived</Tag>
            </>
          ) : null}
          {art.sources.length > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <Button
                variant="text"
                size="xs"
                aria-expanded={sourcesOpen}
                onClick={() => {
                  setSourcesOpen((v) => !v);
                }}
                className="-mx-1.5 h-5"
              >
                <span className="inline-flex items-center gap-1 text-caption">
                  <span>
                    {art.sources.length} source{art.sources.length === 1 ? "" : "s"}
                    {unreadCount > 0 ? ` · ${String(unreadCount)} unread` : ""}
                  </span>
                  <span aria-hidden="true" className={cn("inline-flex transition-transform duration-hover ease-out", sourcesOpen && "rotate-180")}>
                    <ChevronDownIcon size={12} />
                  </span>
                </span>
              </Button>
            </>
          ) : null}
        </div>

        {sourcesOpen && art.sources.length > 0 ? <SourcesDisclosure art={art} /> : null}

        {art.needsReview ? (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-row bg-sunken px-3.5 py-2 text-label text-attention-text">
            <span className="min-w-0 flex-1">A message this was made from was forgotten. Keep this output or delete it.</span>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                void resolveReview(art.id).then(() => reload().then(onChanged));
              }}
            >
              Keep it
            </Button>
          </div>
        ) : null}

        {reviseOpen ? (
          <ReviseForm
            art={art}
            onCancel={() => {
              setReviseOpen(false);
            }}
            onConflict={adopt}
            onDraft={(p) => {
              setReviseOpen(false);
              setPending(p);
              setConflict(null);
              setBaseRev(null);
              setTab("edit");
            }}
          />
        ) : null}

        {note !== null ? (
          <p role="status" className="text-label text-ink-2">
            {note}
          </p>
        ) : null}
      </header>

      <Tabs label="Output" value={tab} onValueChange={(v) => isTab(v) && setTab(v)} items={TABS} className="shrink-0" />

      <div className="flex min-h-0 flex-1 flex-col pt-5">
        {tab === "preview" ? <PreviewFrame kind={art.kind} title={art.title} body={art.body} label={art.label} version={`${art.id}:${String(art.headRev)}`} /> : null}
        {tab === "source" ? <SourceView body={art.body} /> : null}
        {tab === "edit" ? (
          <>
            {conflict ? (
              <div role="alert" className="mb-3 flex flex-wrap items-center gap-3 rounded-xs bg-sunken px-3.5 py-2.5 text-label text-attention-text">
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
        {tab === "files" ? <Files key={art.id} art={art} tools={fileTools} onChanged={() => void reload().then(onChanged)} /> : null}
      </div>
    </article>
  );
}
