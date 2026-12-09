import { Button, Field, Segmented, Textarea, Tile, cn } from "@liberty/ds";
import type { ItemId } from "@liberty/domain";
import { archive, edit } from "@liberty/domain";
import { ArchiveIcon, ChatCircleDotsIcon, FileTextIcon, FloppyDiskIcon, PlusIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { Empty } from "../shell/parts";
import type { Note, Space } from "./model";
import { excerpt, plural, wordCount } from "./model";
import { Count } from "./parts";
import { Prose } from "./prose";

type Mode = "write" | "preview" | "split";

const MODES = [
  { value: "write", label: "Write" },
  { value: "preview", label: "Preview" },
  { value: "split", label: "Split" },
] as const;

const isMode = (value: string): value is Mode => value === "write" || value === "preview" || value === "split";

/** The doc library: every note in the space, searchable, newest first. */
function Library({
  notes,
  selected,
  onSelect,
  onNew,
}: {
  notes: readonly Note[];
  selected: ItemId<"note"> | null;
  onSelect: (id: ItemId<"note">) => void;
  onNew: () => void;
}) {
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = needle ? notes.filter((note) => `${note.fields.title}\n${note.body}`.toLowerCase().includes(needle)) : notes;
  return (
    <aside aria-label="Doc library" className="flex min-h-0 flex-col border-e border-line bg-sunken @max-split/horizon:max-h-72 @max-split/horizon:border-e-0 @max-split/horizon:border-b">
      <div className="flex flex-col gap-3 px-4 pt-4.5 pb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-body-sm font-medium text-ink">Docs & notes</h2>
          <Count>{notes.length}</Count>
          <span className="flex-1" />
          <Button variant="secondary" size="xs" icon={<PlusIcon />} onClick={onNew}>
            New doc
          </Button>
        </div>
        <Field
          label="Search docs"
          type="search"
          placeholder="Search titles and words"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
          className="w-full"
        />
      </div>
      <ul aria-label="Docs" className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-3 pt-0.5 pb-4 scrollbar-quiet">
        {shown.map((note) => {
          const current = note.id === selected;
          const words = wordCount(note.body);
          return (
            <li key={note.id}>
              <Tile
                selected={current}
                aria-current={current ? "true" : undefined}
                onClick={() => {
                  onSelect(note.id);
                }}
              >
                <span className="flex items-start gap-2.5">
                  <FileTextIcon size={15} weight={current ? "fill" : "regular"} aria-hidden="true" className={cn("mt-0.5 shrink-0", current ? "text-ink" : "text-ink-3")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-sm font-medium text-ink">{note.fields.title || "Untitled"}</span>
                    <span className="mt-0.5 line-clamp-2 text-caption text-ink-3">{excerpt(note.body, 110) || "Empty doc"}</span>
                    <span className="mt-1.5 block text-micro font-medium text-ink-3 tabular-nums">{plural(words, "word")}</span>
                  </span>
                </span>
              </Tile>
            </li>
          );
        })}
        {shown.length === 0 ? <li className="px-2 py-6 text-center text-label text-ink-3">{needle ? `No doc mentions “${query.trim()}”.` : "No docs yet."}</li> : null}
      </ul>
    </aside>
  );
}

/** One doc open in the studio: its title, its words in Markdown, and the preview beside or instead of them. */
function Studio({ space, note }: { space: Space; note: Note }) {
  const commit = useCommit();
  const { ask } = useShell();
  const [title, setTitle] = useState(note.fields.title);
  const [body, setBody] = useState(note.body);
  const [mode, setMode] = useState<Mode>("split");
  const dirty = title.trim() !== note.fields.title || body !== note.body;
  // What leaving the doc should keep: the latest draft on the latest version, unless it was archived on the way out.
  const latest = useRef({ note, title, body, dirty, commit, gone: false });
  latest.current = { note, title, body, dirty, commit, gone: latest.current.gone };

  const save = () => {
    if (!dirty) return;
    const called = title.trim() || "Untitled";
    void commit(`Saved “${called}”`, edit(note, { title: called }, body));
  };

  // Moving to another doc keeps your words: an unsaved draft is saved as you leave it.
  useEffect(() => {
    const draft = latest;
    return () => {
      const last = draft.current;
      if (!last.dirty || last.gone) return;
      const called = last.title.trim() || "Untitled";
      void last.commit(`Saved “${called}”`, edit(last.note, { title: called }, last.body));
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
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-b border-line px-6 py-3 @max-room-narrow/horizon:px-4">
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
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            icon={<ChatCircleDotsIcon />}
            onClick={() => {
              ask(
                `Read my “${title.trim() || "Untitled"}” doc in ${space.fields.name} and tell me what is missing, unclear or risky. Then suggest the next section to write.\n\n${excerpt(body, 1400)}`,
              );
            }}
          >
            Ask Liber
          </Button>
          <Button variant={dirty ? "primary" : "secondary"} size="sm" icon={<FloppyDiskIcon />} disabled={!dirty} onClick={save} aria-keyshortcuts="Control+S">
            {dirty ? "Save" : "Saved"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<ArchiveIcon />}
            onClick={() => {
              latest.current.gone = true;
              void commit(`Archived “${note.fields.title}”`, archive(note));
            }}
          >
            Archive
          </Button>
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
              placeholder={"# Heading\n\nWrite in Markdown: lists, - [ ] checklists, **bold**, `code` and > quotes."}
              hint={`${plural(words, "word")} · ${String(minutes)} min read · Ctrl S saves`}
              onChange={(event) => {
                setBody(event.target.value);
              }}
            />
          </div>
        )}
        {mode === "write" ? null : (
          <div className="min-h-0 overflow-y-auto px-8 py-7 scrollbar-quiet @max-room-narrow/horizon:px-4">
            {/* The document's own head, ruled off, so a Markdown heading below reads as the first section, not a second title. */}
            <header className="mb-7 border-b border-line pb-4.5">
              <p className="text-caption font-medium text-ink-3">Preview</p>
              <h2 className="mt-2 text-title font-medium tracking-tight text-pretty text-ink">{title.trim() || "Untitled"}</h2>
              <p className="mt-2.5 flex flex-wrap items-center gap-x-2 text-caption text-ink-3 tabular-nums">
                <span>{plural(words, "word")}</span>
                <span aria-hidden="true">·</span>
                <span>{minutes} min read</span>
                <span aria-hidden="true">·</span>
                <span>{space.fields.name}</span>
              </p>
            </header>
            <Prose text={body} empty={<p className="text-body text-ink-3">Nothing written yet. Start on the left; it reads here as you type.</p>} />
          </div>
        )}
      </div>
    </article>
  );
}

export interface DocsTabProps {
  readonly space: Space;
  readonly notes: readonly Note[];
  readonly selected: ItemId<"note"> | null;
  onSelect(id: ItemId<"note">): void;
  onNew(): void;
}

/** Docs & notes as a document studio: the library on the left, the open doc in Markdown on the right. */
export function DocsTab({ space, notes, selected, onSelect, onNew }: DocsTabProps) {
  const note = notes.find((each) => each.id === selected) ?? null;
  return (
    <div className="grid min-h-0 w-full flex-1 grid-cols-[18.5rem_minmax(0,1fr)] @max-split/horizon:grid-cols-1 @max-split/horizon:grid-rows-[auto_minmax(0,1fr)]">
      <Library notes={notes} selected={note?.id ?? null} onSelect={onSelect} onNew={onNew} />
      {note ? (
        <Studio key={note.id} space={space} note={note} />
      ) : (
        <div className="grid min-h-0 place-items-center p-8">
          <Empty
            icon={<FileTextIcon />}
            title={notes.length === 0 ? `No docs in ${space.fields.name} yet` : "Pick a doc"}
            line={notes.length === 0 ? "Specs, postmortems, plans: write them in Markdown here, beside the work they describe." : "Choose one from the library, or start a new one."}
          >
            <Button variant="primary" size="sm" icon={<PlusIcon />} onClick={onNew}>
              New doc
            </Button>
          </Empty>
        </div>
      )}
    </div>
  );
}
