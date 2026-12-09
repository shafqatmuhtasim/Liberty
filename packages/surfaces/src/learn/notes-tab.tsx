import { useItems } from "@liberty/client";
import { Button, Card, Field, IconButton, Segmented, Select, Textarea, Tile, toast } from "@liberty/ds";
import type { Item, SubskillId } from "@liberty/domain";
import { archive, create, edit } from "@liberty/domain";
import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowSquareOutIcon,
  BookOpenTextIcon,
  ChatCircleDotsIcon,
  CheckCircleIcon,
  CopyIcon,
  FloppyDiskIcon,
  LinkSimpleIcon,
  NotePencilIcon,
  PlusIcon,
  TrayArrowDownIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { Tag } from "../shell/parts";
import type { TrackModel } from "./model";
import { STATE_LOOK, feynmanTitle, plural, resourceTag, wordCount } from "./model";
import { Panel, PanelEmpty } from "./parts";
import { Prose } from "./prose";

type Note = Item<"note">;
type Curiosity = Item<"curiosity">;

function safeHref(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

const domainOf = (url: string | null) => {
  const href = safeHref(url);
  return href ? new URL(href).hostname.replace(/^www\./, "") : null;
};

/** One subskill's Feynman note, written in your own words: plain enough to teach, honest about its gaps. */
function FeynmanEditor({ model, subskill, note, onBack }: { model: TrackModel; subskill: SubskillId; note: Note | undefined; onBack: () => void }) {
  const commit = useCommit();
  const { ask } = useShell();
  const name = model.nameOf(subskill);
  const [draft, setDraft] = useState(note?.body ?? "");
  const [view, setView] = useState<"write" | "preview">(note?.body ? "preview" : "write");
  const dirty = draft !== (note?.body ?? "");
  const words = wordCount(draft);

  const save = () => {
    if (!dirty) return;
    if (note) void commit(`Saved your note on ${name}`, edit(note, {}, draft));
    else void commit(`Wrote a Feynman note on ${name}`, create("note", null, { title: feynmanTitle(model.track.id, subskill) }, draft));
  };

  return (
    <div
      className="flex flex-col"
      onKeyDown={(event) => {
        if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          save();
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2.5 border-b border-line px-4.5 py-3">
        <IconButton label="All subskills" icon={<ArrowLeftIcon />} onClick={onBack} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-sm font-medium text-ink">{name}</p>
          <p className="text-caption text-ink-3 tabular-nums">
            {plural(words, "word")} · {dirty ? "Unsaved" : note ? "Saved" : "Not written yet"}
          </p>
        </div>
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
      </div>
      <div className="px-5 py-5">
        {view === "write" ? (
          <Textarea
            label={`Feynman note on ${name}`}
            hideLabel
            rows={14}
            autoGrow
            value={draft}
            placeholder={`# ${name} (own words)\n\nExplain it to a smart 12-year-old. Where your words go vague, that is the gap to drill.`}
            hint="Markdown · Ctrl S saves · No copying: write it from memory."
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
        ) : (
          <Prose text={draft} empty={<p className="text-body text-ink-3">Nothing written yet. Switch to Write and explain it in your own words.</p>} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4.5 py-3">
        <Button variant={dirty ? "primary" : "secondary"} size="sm" icon={<FloppyDiskIcon />} disabled={!dirty} aria-keyshortcuts="Control+S" onClick={save}>
          {dirty ? "Save note" : "Saved"}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          icon={<ChatCircleDotsIcon />}
          disabled={words === 0}
          onClick={() => {
            ask(
              `Check my Feynman explanation of “${name}” (${model.track.fields.goal}). Find every place it is vague, wrong or hand-waves past the hard part, and ask me the one question that would expose the biggest gap. Don’t rewrite it for me.\n\n${draft.trim()}`,
            );
          }}
        >
          Check my explanation with Liber
        </Button>
        <span className="flex-1" />
        {note ? (
          <IconButton
            label={`Archive the note on ${name}`}
            icon={<ArchiveIcon />}
            onClick={() => {
              void commit(`Archived your note on ${name}`, archive(note));
              onBack();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

function Coverage({ model, notes, onOpen }: { model: TrackModel; notes: ReadonlyMap<SubskillId, Note>; onOpen: (id: SubskillId) => void }) {
  return (
    <ul aria-label="Feynman notes by subskill" className="flex flex-col gap-2 p-3">
      {model.graph.subskills.map((s) => {
        const note = notes.get(s.id);
        const words = note ? wordCount(note.body) : 0;
        const state = model.stateOf(s.id);
        return (
          <li key={s.id}>
            <Tile onClick={() => onOpen(s.id)}>
              <span className="flex items-start gap-3">
                {note ? (
                  <CheckCircleIcon size={17} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0 text-positive" />
                ) : (
                  <NotePencilIcon size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-4" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex items-start gap-2">
                    <span className="min-w-0 flex-1 text-body-sm font-medium text-pretty text-ink">{s.name}</span>
                    <Tag tone={STATE_LOOK[state].tone}>{STATE_LOOK[state].label}</Tag>
                  </span>
                  <span className="mt-1 line-clamp-2 text-caption text-ink-3">
                    {note ? `${plural(words, "word")} · ${note.body.replace(/[#>*`_-]/g, "").replace(/\s+/g, " ").trim().slice(0, 140)}` : "Not explained yet. Writing it is the fastest way to find the gaps."}
                  </span>
                </span>
              </span>
            </Tile>
          </li>
        );
      })}
    </ul>
  );
}

function ResourceRow({ link, filed, trackId }: { link: Curiosity; filed: boolean; trackId: TrackModel["track"]["id"] }) {
  const commit = useCommit();
  const href = safeHref(link.fields.url);
  const domain = domainOf(link.fields.url);
  return (
    <li className="arrive flex items-center gap-3 border-t border-line py-3 ps-4.5 pe-2.5 first:border-t-0">
      <span aria-hidden="true" className="inline-grid size-8 shrink-0 place-items-center rounded-xs bg-sunken text-ink-3 shadow-hairline">
        <BookOpenTextIcon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-body-sm font-medium text-ink">{link.fields.title}</p>
        <p className="mt-0.5 truncate text-caption text-ink-3">{domain ?? "No link"}</p>
      </div>
      {filed ? null : (
        <IconButton
          label={`File ${link.fields.title} under this track`}
          icon={<TrayArrowDownIcon />}
          onClick={() => void commit(`Filed ${link.fields.title} under this track`, edit(link, {}, resourceTag(trackId)))}
        />
      )}
      {href ? (
        <>
          <IconButton
            label={`Copy link to ${link.fields.title}`}
            icon={<CopyIcon />}
            onClick={() => {
              navigator.clipboard
                .writeText(href)
                .then(() => {
                  toast("Link copied");
                })
                .catch(() => {
                  toast("Couldn’t reach the clipboard.");
                });
            }}
          />
          <IconButton
            label={`Open ${link.fields.title}`}
            icon={<ArrowSquareOutIcon />}
            onClick={() => {
              window.open(href, "_blank", "noopener,noreferrer");
            }}
          />
        </>
      ) : null}
      {filed ? <IconButton label={`Archive ${link.fields.title}`} icon={<ArchiveIcon />} onClick={() => void commit(`Archived ${link.fields.title}`, archive(link))} /> : null}
    </li>
  );
}

function AddResource({ model }: { model: TrackModel }) {
  const commit = useCommit();
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const typed = url.trim();
  const href = typed ? safeHref(/^[a-z]+:/i.test(typed) ? typed : `https://${typed}`) : null;
  const bad = typed !== "" && href === null;
  return (
    <form
      aria-label="Add a study resource"
      className="flex flex-col gap-2.5 border-t border-line bg-sunken p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const called = title.trim() || domainOf(href) || "";
        if (!called || bad) return;
        setTitle("");
        setUrl("");
        void commit(`Saved ${called} for ${model.track.fields.goal}`, create("curiosity", null, { title: called, url: href }, resourceTag(model.track.id)));
      }}
    >
      <Field
        label="Resource title"
        placeholder="The Raft paper, a talk, a chapter"
        autoComplete="off"
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
        className="w-full"
      />
      <Field
        label="Link"
        type="url"
        inputMode="url"
        placeholder="https://"
        autoComplete="off"
        value={url}
        onChange={(event) => {
          setUrl(event.target.value);
        }}
        className="w-full"
      />
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary" size="sm" icon={<PlusIcon />} disabled={bad || (!title.trim() && !href)}>
          Add resource
        </Button>
        {bad ? <p className="text-caption text-attention-text">Only web links open from here.</p> : null}
      </div>
    </form>
  );
}

export interface NotesTabProps {
  readonly model: TrackModel;
  /** The subskill whose note is open, or null for the coverage map. */
  readonly open: SubskillId | null;
  onOpen(id: SubskillId | null): void;
}

/** Feynman notes for every subskill on the left, study references on the right. Reading never moves mastery. */
export function NotesTab({ model, open, onOpen }: NotesTabProps) {
  const notes = useItems("note");
  const links = useItems("curiosity");
  const byId = new Map<SubskillId, Note>();
  for (const s of model.graph.subskills) {
    const note = notes.find((each) => each.fields.title === feynmanTitle(model.track.id, s.id));
    if (note) byId.set(s.id, note);
  }
  const tag = resourceTag(model.track.id);
  const filed = links.filter((link) => link.body.trim() === tag);
  const loose = links.filter((link) => link.spaceId === null && !link.body.trim().startsWith("learn:"));

  return (
    <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-start gap-6 @max-split/horizon:grid-cols-1">
      <Panel
        title="Your Feynman explanations"
        icon={<NotePencilIcon size={16} />}
        count={byId.size}
        note={`${String(byId.size)} of ${plural(model.graph.subskills.length, "subskill")} explained in your own words`}
        actions={
          <Select
            label="Show the note for"
            size="sm"
            value={open ?? "all"}
            options={[{ value: "all", label: "All subskills" }, ...model.graph.subskills.map((s) => ({ value: s.id, label: s.name }))]}
            onValueChange={(value) => {
              onOpen(model.graph.subskills.find((s) => s.id === value)?.id ?? null);
            }}
            className="w-56 min-w-0"
          />
        }
      >
        {open ? (
          <FeynmanEditor key={`${open}:${byId.get(open)?.id ?? "new"}`} model={model} subskill={open} note={byId.get(open)} onBack={() => onOpen(null)} />
        ) : (
          <Coverage model={model} notes={byId} onOpen={onOpen} />
        )}
      </Panel>

      <div className="flex min-w-0 flex-col gap-5">
        <Panel title="Study resources & references" icon={<LinkSimpleIcon size={16} />} count={filed.length} note={`Filed under ${model.track.fields.goal}`}>
          {filed.length > 0 ? (
            <ul aria-label="Study resources" className="flex flex-col">
              {filed.map((link) => (
                <ResourceRow key={link.id} link={link} filed trackId={model.track.id} />
              ))}
            </ul>
          ) : (
            <PanelEmpty>No references filed yet. Keep the paper, the talk and the chapter here, beside the reps they feed.</PanelEmpty>
          )}
          {loose.length > 0 ? (
            <div className="border-t border-line">
              <p className="px-4.5 pt-3 text-caption font-medium text-ink-3">Unfiled curiosities</p>
              <ul aria-label="Unfiled curiosities" className="flex flex-col">
                {loose.slice(0, 5).map((link) => (
                  <ResourceRow key={link.id} link={link} filed={false} trackId={model.track.id} />
                ))}
              </ul>
            </div>
          ) : null}
          <AddResource model={model} />
        </Panel>
        <Card variant="inset" padding="none">
          <div className="flex items-start gap-3 px-4.5 py-4">
            <BookOpenTextIcon size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-3" />
            <p className="text-label text-pretty text-ink-2">
              Passive reading never moves mastery. Read, close the tab, then explain it here or drill it in the studio: only attempts count.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
