import { ArchiveIcon, Button, DocIcon, Field, IconButton, NavItem, PlusIcon, Popover, Segmented, SparkIcon, Textarea, cn } from "@liberty/ds";
import { ARTIFACT_KIND_LABEL, archive, create, edit } from "@liberty/domain";
import { useEffect, useRef, useState } from "react";
import { ArtifactDetail } from "../shell/artifacts/detail";
import type { ArtifactSummaryWire } from "../shell/artifacts/model";
import { outputIdOf, outputKey, useSpaceOutputs } from "../shell/artifacts/space-outputs";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { Empty } from "../shell/parts";
import type { CustomSpaceTab } from "../shell/space-tabs";
import { CustomTabView, customTabIcon, pageMeta } from "./custom-tabs";
import type { Note, Space, SpaceBody } from "./model";
import { CUSTOM_PREFIX, excerpt, localId, plural, wordCount } from "./model";
import { Prose } from "./prose";

type Mode = "write" | "preview" | "split";

const MODES = [
  { value: "write", label: "Write" },
  { value: "preview", label: "Preview" },
  { value: "split", label: "Split" },
] as const;

const isMode = (value: string): value is Mode => value === "write" || value === "preview" || value === "split";

type NewKind = "doc" | "checklist" | "links";

const NEW_KINDS = [
  { value: "doc", label: "Doc" },
  { value: "checklist", label: "Checklist" },
  { value: "links", label: "Links" },
] as const;

/** One form for anything new in the studio: a Markdown doc, a checklist or a link board. */
function NewItem({ body, onDoc, onPage }: { body: SpaceBody; onDoc: (title: string) => void; onPage: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<NewKind>("doc");
  const called = name.trim();
  const close = () => {
    setOpen(false);
    setName("");
    setKind("doc");
  };
  return (
    <Popover
      label="New"
      size="sm"
      align="end"
      open={open}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else close();
      }}
      trigger={<IconButton label="New doc or page" icon={<PlusIcon />} />}
    >
      <Popover.Header title="New" />
      <form
        className="flex flex-col gap-3 px-1.5 pb-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (kind === "doc") {
            onDoc(called || "Untitled doc");
          } else {
            if (!called) return;
            const id = localId();
            const tab: CustomSpaceTab = { id, label: called, kind, content: "", items: [] };
            body.write(`Added ${called}`, (current) => ({ ...current, customTabs: [...current.customTabs, tab] }));
            onPage(`${CUSTOM_PREFIX}${id}`);
          }
          close();
        }}
      >
        <Segmented
          label="Kind"
          value={kind}
          options={NEW_KINDS}
          onValueChange={(value) => {
            setKind(value === "checklist" || value === "links" ? value : "doc");
          }}
          className="w-full"
        />
        <Field
          label="Name"
          placeholder={kind === "doc" ? "Untitled doc" : kind === "checklist" ? "Launch checklist" : "References"}
          autoComplete="off"
          maxLength={80}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          className="w-full"
        />
        <Button type="submit" variant="primary" size="sm" disabled={kind !== "doc" && !called}>
          Create
        </Button>
      </form>
    </Popover>
  );
}

function GroupHead({ children }: { children: string }) {
  return <p className="px-2.5 pt-3 pb-1 text-caption text-ink-3">{children}</p>;
}

/** The library: pages first, then every doc, newest first, searchable. */
function Library({
  notes,
  pages,
  outputs,
  selected,
  body,
  onSelect,
  onDoc,
}: {
  notes: readonly Note[];
  pages: readonly CustomSpaceTab[];
  /** Library outputs saved to this Space: spreadsheets, slides, charts, prototypes and generated documents. */
  outputs: readonly ArtifactSummaryWire[];
  selected: string | null;
  body: SpaceBody;
  onSelect: (key: string) => void;
  onDoc: (title: string) => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const docs = needle ? notes.filter((note) => `${note.fields.title}\n${note.body}`.toLowerCase().includes(needle)) : notes;
  const shownPages = needle ? pages.filter((page) => `${page.label}\n${page.content}`.toLowerCase().includes(needle)) : pages;
  const shownOutputs = needle ? outputs.filter((output) => output.title.toLowerCase().includes(needle)) : outputs;
  return (
    <aside aria-label="Docs library" className="flex min-h-0 flex-col border-e border-line bg-sunken @max-split/horizon:max-h-72 @max-split/horizon:border-e-0 @max-split/horizon:border-b">
      <div className="flex flex-col gap-3 px-3.5 pt-4 pb-2">
        <div className="flex min-h-8.5 items-center gap-2 ps-1">
          <h2 className="text-section text-ink">Library</h2>
          <span className="text-label text-ink-3 tabular-nums">{notes.length + pages.length}</span>
          <span className="flex-1" />
          <NewItem body={body} onDoc={onDoc} onPage={onSelect} />
        </div>
        <Field
          label="Search docs"
          type="search"
          placeholder="Search"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          className="w-full"
        />
      </div>
      <nav aria-label="Docs and pages" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pb-4 scrollbar-quiet">
        {shownPages.length > 0 ? (
          <>
            <GroupHead>Pages</GroupHead>
            {shownPages.map((page) => {
              const key = `${CUSTOM_PREFIX}${page.id}`;
              return (
                <NavItem
                  key={key}
                  label={page.label}
                  icon={customTabIcon(page.kind)}
                  current={selected === key}
                  trailing={pageMeta(page)}
                  onClick={() => {
                    onSelect(key);
                  }}
                />
              );
            })}
          </>
        ) : null}
        {docs.length > 0 ? (
          <>
            {shownPages.length > 0 ? <GroupHead>Docs</GroupHead> : <span className="h-1.5" />}
            {docs.map((note) => (
              <NavItem
                key={note.id}
                label={note.fields.title || "Untitled"}
                icon={<DocIcon size={16} />}
                current={selected === note.id}
                trailing={String(wordCount(note.body))}
                onClick={() => {
                  onSelect(note.id);
                }}
              />
            ))}
          </>
        ) : null}
        {shownOutputs.length > 0 ? (
          <>
            <GroupHead>Outputs</GroupHead>
            {shownOutputs.map((output) => (
              <NavItem
                key={output.id}
                label={output.title}
                icon={<DocIcon size={16} />}
                current={selected === outputKey(output.id)}
                trailing={ARTIFACT_KIND_LABEL[output.kind]}
                onClick={() => {
                  onSelect(outputKey(output.id));
                }}
              />
            ))}
          </>
        ) : null}
        {docs.length === 0 && shownPages.length === 0 && shownOutputs.length === 0 ? <p className="px-2.5 py-6 text-center text-label text-ink-3">{needle ? `No results for “${query.trim()}”.` : "No docs yet."}</p> : null}
      </nav>
    </aside>
  );
}

/** One doc open in the studio: its title, its words in Markdown, and the preview beside or instead of them. Leaving it saves it. */
function Studio({ space, note }: { space: Space; note: Note }) {
  const commit = useCommit();
  const { ask } = useShell();
  const [title, setTitle] = useState(note.fields.title);
  const [body, setBody] = useState(note.body);
  const [mode, setMode] = useState<Mode>("preview");
  // The words last sent, so a blur and the switch that follows it never save the same draft twice.
  const [sent, setSent] = useState<{ readonly title: string; readonly body: string } | null>(null);
  const called = title.trim() || "Untitled";
  const changed = called !== note.fields.title || body !== note.body;
  const dirty = changed && (sent === null || sent.title !== called || sent.body !== body);
  const latest = useRef({ note, called, body, dirty, commit, gone: false });
  latest.current = { note, called, body, dirty, commit, gone: latest.current.gone };

  const save = () => {
    const last = latest.current;
    if (!last.dirty || last.gone) return;
    void last.commit(`Saved “${last.called}”`, edit(last.note, { title: last.called }, last.body));
    last.dirty = false;
    setSent({ title: last.called, body: last.body });
  };

  // Moving to another doc keeps your words: an unsaved draft is saved as you leave it.
  useEffect(() => {
    const draft = latest;
    return () => {
      const last = draft.current;
      if (!last.dirty || last.gone) return;
      void last.commit(`Saved “${last.called}”`, edit(last.note, { title: last.called }, last.body));
    };
  }, []);

  const words = wordCount(body);
  const minutes = Math.max(1, Math.round(words / 220));

  return (
    <article
      aria-label={note.fields.title || "Untitled doc"}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          save();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) save();
      }}
    >
      <div className="flex min-h-15 flex-wrap items-center gap-x-3 gap-y-2.5 border-b border-line px-6 py-3 @max-room-narrow/horizon:px-4">
        <Field
          label="Doc title"
          placeholder="Untitled"
          autoComplete="off"
          value={title}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
          className="min-w-48 flex-1"
        />
        <Segmented
          label="Editor layout"
          value={mode}
          options={MODES}
          onValueChange={(value) => {
            if (isMode(value)) setMode(value);
          }}
        />
        <div className="flex items-center gap-1">
          <Button variant={dirty ? "primary" : "ghost"} size="sm" disabled={!dirty} onClick={save} aria-keyshortcuts="Control+S">
            {dirty ? "Save" : "Saved"}
          </Button>
          <IconButton
            label="Ask Liber about this doc"
            icon={<SparkIcon />}
            onClick={() => {
              ask(`Read my “${called}” doc in ${space.fields.name} and tell me what is missing, unclear or risky. Then suggest the next section to write.\n\n${excerpt(body, 1400)}`);
            }}
          />
          <IconButton
            label={`Archive ${called}`}
            icon={<ArchiveIcon />}
            onClick={() => {
              latest.current.gone = true;
              void commit(`Archived “${note.fields.title}”`, archive(note));
            }}
          />
        </div>
      </div>

      <div className={cn("grid min-h-0 flex-1", mode === "split" ? "grid-cols-2 @max-split/horizon:grid-cols-1" : "grid-cols-1")}>
        {mode === "preview" ? null : (
          <div
            className={cn(
              "flex min-h-0 flex-col overflow-y-auto px-6 py-5 scrollbar-quiet @max-room-narrow/horizon:px-4",
              mode === "split" && "border-e border-line @max-split/horizon:border-e-0 @max-split/horizon:border-b",
            )}
          >
            <Textarea
              label="Doc body"
              hideLabel
              fill
              rows={12}
              value={body}
              placeholder={"# Heading\n\nWrite in Markdown"}
              hint={`${plural(words, "word")} · ${String(minutes)} min read · Ctrl+S saves`}
              onChange={(event) => {
                setBody(event.target.value);
              }}
            />
          </div>
        )}
        {mode === "write" ? null : (
          <div className="min-h-0 overflow-y-auto px-8 py-7 scrollbar-quiet @max-room-narrow/horizon:px-4">
            <header className="mb-7 border-b border-line pb-4.5">
              <h2 className="text-title text-pretty text-ink">{called}</h2>
              <p className="mt-2.5 flex flex-wrap items-center gap-x-2 text-caption text-ink-3 tabular-nums">
                <span>{plural(words, "word")}</span>
                <span aria-hidden="true">·</span>
                <span>{minutes} min read</span>
              </p>
            </header>
            <div className="w-full max-w-prose">
              <Prose text={body} hideTitle={called} empty={<p className="text-body text-ink-3">Empty doc.</p>} />
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export interface DocsTabProps {
  readonly space: Space;
  readonly notes: readonly Note[];
  readonly body: SpaceBody;
  /** A note id, or `custom:<id>` for a page. */
  readonly selected: string | null;
  onSelect(key: string): void;
  onNewDoc(title: string): void;
}

/** The document studio: the library on the left, the open doc or page on the right. */
export function DocsTab({ space, notes, body, selected, onSelect, onNewDoc }: DocsTabProps) {
  const pages = body.customTabs.filter((tab) => tab.kind !== "board");
  const { outputs, reload } = useSpaceOutputs(space.id);
  const outputId = outputIdOf(selected);
  const page = selected?.startsWith(CUSTOM_PREFIX) ? pages.find((each) => `${CUSTOM_PREFIX}${each.id}` === selected) : undefined;
  const note = page || outputId ? null : (notes.find((each) => each.id === selected) ?? null);
  const current = outputId ? outputKey(outputId) : page ? `${CUSTOM_PREFIX}${page.id}` : (note?.id ?? null);
  return (
    <div className="grid min-h-0 w-full flex-1 grid-cols-[17rem_minmax(0,1fr)] @max-split/horizon:grid-cols-1 @max-split/horizon:grid-rows-[auto_minmax(0,1fr)]">
      <Library notes={notes} pages={pages} outputs={outputs} selected={current} body={body} onSelect={onSelect} onDoc={onNewDoc} />
      {outputId ? (
        <ArtifactDetail
          key={outputId}
          id={outputId}
          showBack={false}
          onClose={() => {
            onSelect(notes[0]?.id ?? "");
          }}
          onChanged={reload}
        />
      ) : page ? (
        <CustomTabView
          key={page.id}
          tab={page}
          body={body}
          onRemoved={() => {
            onSelect(notes[0]?.id ?? "");
          }}
        />
      ) : note ? (
        <Studio key={note.id} space={space} note={note} />
      ) : (
        <div className="grid min-h-0 place-items-center p-8">
          <Empty icon={<DocIcon />} title="No docs yet" line={`Write the first doc for ${space.fields.name}.`}>
            <Button
              variant="primary"
              size="sm"
              icon={<PlusIcon />}
              onClick={() => {
                onNewDoc("Untitled doc");
              }}
            >
              New doc
            </Button>
          </Empty>
        </div>
      )}
    </div>
  );
}

export const newDocOp = (space: Space, title: string) => create("note", space.id, { title }, `# ${title}\n\n`);
