import { useItems } from "@liberty/client";
import { Button, IconButton, Segmented, Textarea } from "@liberty/ds";
import type { Item, SubskillId } from "@liberty/domain";
import { archive, create, edit } from "@liberty/domain";
import { ArchiveIcon, CaretDownIcon, ChatCircleDotsIcon, FloppyDiskIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import type { TrackModel } from "./model";
import { feynmanTitle, plural, wordCount } from "./model";
import { Prose } from "./prose";

type Note = Item<"note">;

/** The Feynman note for one subskill of a track, if you have written one. */
export function useFeynmanNote(model: TrackModel, subskill: SubskillId): Note | undefined {
  const title = feynmanTitle(model.track.id, subskill);
  return useItems("note").find((each) => each.fields.title === title);
}

interface EditorProps {
  readonly model: TrackModel;
  readonly subskill: SubskillId;
  readonly note: Note | undefined;
}

/** Your explanation of one subskill, in Markdown: written, previewed and saved where you are. Ctrl S saves; so does leaving it. */
function Editor({ model, subskill, note }: EditorProps) {
  const commit = useCommit();
  const { ask } = useShell();
  const name = model.nameOf(subskill);
  const saved = note?.body ?? "";
  const [draft, setDraft] = useState(saved);
  const [view, setView] = useState<"write" | "preview">(saved.trim() ? "preview" : "write");
  const [sent, setSent] = useState<string | null>(null);
  const dirty = draft !== saved && draft !== sent;
  const words = wordCount(draft);

  const latest = useRef({ draft, dirty, note, commit });
  latest.current = { draft, dirty, note, commit };
  const trackId = model.track.id;

  const save = () => {
    const last = latest.current;
    if (!last.dirty) return;
    if (last.note) void last.commit(`Saved your note on ${name}`, edit(last.note, {}, last.draft));
    else void last.commit(`Wrote a Feynman note on ${name}`, create("note", null, { title: feynmanTitle(trackId, subskill) }, last.draft));
    last.dirty = false;
    setSent(last.draft);
  };

  // Closing the drawer or picking another subskill keeps your words.
  useEffect(() => {
    const draftRef = latest;
    return () => {
      const last = draftRef.current;
      if (!last.dirty) return;
      if (last.note) void last.commit(`Saved your note on ${name}`, edit(last.note, {}, last.draft));
      else void last.commit(`Wrote a Feynman note on ${name}`, create("note", null, { title: feynmanTitle(trackId, subskill) }, last.draft));
    };
  }, [name, trackId, subskill]);

  return (
    <div
      className="flex flex-col gap-3"
      onKeyDown={(event) => {
        if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          save();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Note view"
          value={view}
          options={[
            { value: "write", label: "Write" },
            { value: "preview", label: "Preview" },
          ]}
          onValueChange={(value) => {
            setView(value === "preview" ? "preview" : "write");
          }}
        />
        <span className="flex-1" />
        <span className="text-caption text-ink-3 tabular-nums">
          {plural(words, "word")} · {dirty ? "Unsaved" : note || sent !== null ? "Saved" : "Not written"}
        </span>
      </div>
      {view === "write" ? (
        <Textarea
          label={`Feynman note on ${name}`}
          hideLabel
          rows={6}
          autoGrow
          value={draft}
          placeholder={`Explain ${name} simply, in your own words.`}
          hint="Markdown · Ctrl+S saves"
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
      ) : (
        <div className="min-h-20 rounded-md bg-raised px-4.5 py-4 shadow-hairline">
          <Prose text={draft} empty={<p className="text-body-sm text-ink-3">Nothing written yet.</p>} compact />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant={dirty ? "primary" : "secondary"} size="xs" icon={<FloppyDiskIcon />} disabled={!dirty} aria-keyshortcuts="Control+S" onClick={save}>
          {dirty ? "Save note" : "Saved"}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          icon={<ChatCircleDotsIcon />}
          disabled={words === 0}
          onClick={() => {
            ask(
              `Check my Feynman explanation of “${name}” (${model.track.fields.goal}). Find every place it is vague, wrong or hand-waves past the hard part, and ask me the one question that would expose the biggest gap. Don’t rewrite it for me.\n\n${draft.trim()}`,
            );
          }}
        >
          Check with Liber
        </Button>
        <span className="flex-1" />
        {note ? (
          <IconButton
            label={`Archive the note on ${name}`}
            icon={<ArchiveIcon />}
            onClick={() => {
              latest.current.dirty = false;
              setDraft("");
              setSent(null);
              setView("write");
              void commit(`Archived your note on ${name}`, archive(note));
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

export interface FeynmanDrawerProps {
  readonly model: TrackModel;
  readonly subskill: SubskillId;
  /** Starts open. */
  readonly defaultOpen?: boolean;
}

/** “My Feynman note” as a drawer that opens in place, so the note lives beside the work it explains. */
export function FeynmanDrawer({ model, subskill, defaultOpen = false }: FeynmanDrawerProps) {
  const note = useFeynmanNote(model, subskill);
  const [open, setOpen] = useState(defaultOpen);
  const words = note ? wordCount(note.body) : 0;
  return (
    <section aria-label="My Feynman note" className="flex flex-col">
      <div className="flex min-h-10 items-center gap-2.5">
        <h3 className="text-body-sm font-medium text-ink">My Feynman note</h3>
        <span className="text-label text-ink-3 tabular-nums">{note ? plural(words, "word") : "Not written"}</span>
        <span className="flex-1" />
        <IconButton
          label={open ? "Close the note" : "Open the note"}
          aria-expanded={open}
          icon={<CaretDownIcon className={open ? "rotate-180 transition-[rotate] duration-hover ease-out" : "transition-[rotate] duration-hover ease-out"} />}
          onClick={() => {
            setOpen(!open);
          }}
        />
      </div>
      {open ? (
        <div className="arrive pt-2">
          <Editor key={subskill} model={model} subskill={subskill} note={note} />
        </div>
      ) : null}
    </section>
  );
}
