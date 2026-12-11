import { useItems } from "@liberty/client";
import { Button, Field, IconButton, PlusIcon, SparkIcon, Switch, Textarea, TrashIcon, cn, toast } from "@liberty/ds";
import { MEMORY_MAX_CHARS, archive, create, edit, isMemoryTitle } from "@liberty/domain";
import type { Item } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { GET_TO_KNOW_ME } from "../shell/get-to-know";
import type { PublicLibertySettings, SettingsUpdatePatch } from "../shell/settings-api";
import { FormField, SettingRow, SettingsGroup, SettingsPage } from "./parts";

type Note = Item<"note">;

/** Past this many memories, a search field appears above the list. */
const SEARCH_FROM = 5;

const TITLE_PREFIX = /^Memory\s*[·:]\s*/i;

/** A memory's title without its "Memory · " lead, so every row shows only what it is about. */
export const memoryTopic = (title: string): string => title.replace(TITLE_PREFIX, "").trim();

/** The title a memory is stored under, never prefixed twice. */
export const toMemoryTitle = (topic: string): string => `Memory · ${memoryTopic(topic)}`;

const topicOf = (note: Note): string => memoryTopic(note.fields.title);

/** The count of characters against the limit, in tabular figures and in the attention ink once over. */
function Counter({ length, className }: { length: number; className?: string }) {
  const over = length > MEMORY_MAX_CHARS;
  return (
    <span className={cn("tabular-nums", over ? "text-attention-text" : "text-ink-3", className)}>
      {over ? "Over limit · " : ""}
      {length} / {MEMORY_MAX_CHARS}
    </span>
  );
}

interface MemoryFormProps {
  readonly initialTopic: string;
  readonly initialBody: string;
  readonly saveLabel: string;
  readonly onSave: (topic: string, body: string) => void;
  readonly onCancel: () => void;
  readonly onDelete?: () => void;
}

/** One memory's topic and facts, written or rewritten in place. Save waits for a topic, some facts, and the limit. */
function MemoryForm({ initialTopic, initialBody, saveLabel, onSave, onCancel, onDelete }: MemoryFormProps) {
  const [topic, setTopic] = useState(initialTopic);
  const [body, setBody] = useState(initialBody);
  const length = body.trim().length;
  const ready = memoryTopic(topic) !== "" && length > 0 && length <= MEMORY_MAX_CHARS;

  return (
    <form
      className="flex flex-col gap-4 px-5 pt-4.5 pb-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSave(memoryTopic(topic), body.trim());
      }}
    >
      <FormField label="Topic">
        {({ id }) => (
          <Field
            id={id}
            label="Topic"
            placeholder="Agency pipeline, Zitemaker, Daily rhythm…"
            value={topic}
            onChange={(event) => {
              setTopic(event.target.value);
            }}
          />
        )}
      </FormField>
      <Textarea
        label="Facts"
        placeholder="Keep it concise — facts, not prose."
        autoGrow
        rows={3}
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
        }}
        hint={<Counter length={length} className="block text-end" />}
      />
      <div className="flex items-center justify-between gap-3">
        <div>
          {onDelete ? (
            <Button type="button" variant="ghost" size="sm" icon={<TrashIcon />} onClick={onDelete}>
              Delete
            </Button>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" disabled={!ready}>
            {saveLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** A saved memory at rest: its topic, how full it is, quiet Edit and Delete, and its facts underneath. */
function MemoryRow({ note, onEdit, onDelete }: { note: Note; onEdit: () => void; onDelete: () => void }) {
  const topic = topicOf(note);
  return (
    <div className="flex flex-col gap-1.5 px-5 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-body-sm text-ink">{topic}</p>
        <div className="flex shrink-0 items-center gap-1">
          <Counter length={note.body.trim().length} className="me-1.5 text-caption" />
          <Button variant="ghost" size="sm" onClick={onEdit}>
            Edit
          </Button>
          <IconButton label={`Delete ${topic}`} icon={<TrashIcon />} onClick={onDelete} />
        </div>
      </div>
      <p className="text-label text-pretty break-words whitespace-pre-wrap text-ink-2">{note.body}</p>
    </div>
  );
}

/**
 * Memories: whether Liber saves facts on its own, then the facts it carries into every conversation, written,
 * rewritten and removed here. The list is the live notes, so it shows even while the server's half of Settings loads.
 */
export function MemoriesTab({
  settings,
  saving,
  update,
}: {
  settings: PublicLibertySettings | null;
  saving: boolean;
  update: (patch: SettingsUpdatePatch) => Promise<PublicLibertySettings>;
}) {
  const { ask } = useShell();
  const commit = useCommit();
  const notes = useItems("note");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Note["id"] | null>(null);
  const [query, setQuery] = useState("");

  const memories = notes.filter((note) => isMemoryTitle(note.fields.title)).toSorted((a, b) => topicOf(a).localeCompare(topicOf(b)));
  const needle = query.trim().toLowerCase();
  const shown = needle === "" ? memories : memories.filter((note) => `${topicOf(note)}\n${note.body}`.toLowerCase().includes(needle));
  const autoMemory = settings?.persona.autoMemory ?? true;

  const toggleAuto = (next: boolean) => {
    update({ persona: { autoMemory: next } }).catch(() => {
      toast("Couldn’t change auto-save. Try again.");
    });
  };

  const startAdding = () => {
    setEditing(null);
    setAdding(true);
  };

  const remove = (note: Note) => {
    setEditing(null);
    void commit(`Deleted memory “${topicOf(note)}”`, archive(note));
  };

  return (
    <SettingsPage
      title="Memories"
      line="Facts Liber carries into every conversation."
      actions={
        <Button variant="primary" size="sm" icon={<PlusIcon />} disabled={adding} onClick={startAdding}>
          Add memory
        </Button>
      }
    >
      <SettingsGroup title="Capture">
        <SettingRow
          title="Auto-save memories"
          description="Let Liber save lasting facts during and after chats. When off, you can still ask Liber to remember something."
          control={<Switch label="Auto-save memories" checked={autoMemory} disabled={settings === null || saving} onCheckedChange={toggleAuto} />}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Saved"
        aside={<span>{memories.length} saved</span>}
        note={`Each memory holds up to ${String(MEMORY_MAX_CHARS)} characters so every one fits into every chat turn.`}
      >
        {adding ? (
          <MemoryForm
            initialTopic=""
            initialBody=""
            saveLabel="Save"
            onCancel={() => {
              setAdding(false);
            }}
            onSave={(topic, body) => {
              void commit(`Saved memory “${topic}”`, create("note", null, { title: toMemoryTitle(topic) }, body));
              setAdding(false);
            }}
          />
        ) : null}

        {memories.length > SEARCH_FROM ? (
          <div className="px-5 py-3">
            <Field
              type="search"
              label="Search memories"
              placeholder="Search memories"
              className="w-full"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
          </div>
        ) : null}

        {memories.length === 0 && !adding ? (
          <div className="flex flex-col gap-3.5 px-5 py-4">
            <p className="text-label text-pretty text-ink-3">No memories saved yet. Add one here, or let Liber interview you.</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" icon={<PlusIcon />} onClick={startAdding}>
                Add memory
              </Button>
              <Button
                variant="secondary"
                size="sm"
                icon={<SparkIcon />}
                onClick={() => {
                  ask(GET_TO_KNOW_ME);
                }}
              >
                Get to know me
              </Button>
            </div>
          </div>
        ) : null}

        {memories.length > 0 && shown.length === 0 ? <p className="px-5 py-4 text-label text-pretty text-ink-3">No memories match “{query.trim()}”.</p> : null}

        {shown.map((note) =>
          editing === note.id ? (
            <MemoryForm
              key={note.id}
              initialTopic={topicOf(note)}
              initialBody={note.body}
              saveLabel="Save"
              onCancel={() => {
                setEditing(null);
              }}
              onDelete={() => {
                remove(note);
              }}
              onSave={(topic, body) => {
                void commit(`Saved memory “${topic}”`, edit(note, { title: toMemoryTitle(topic) }, body));
                setEditing(null);
              }}
            />
          ) : (
            <MemoryRow
              key={note.id}
              note={note}
              onEdit={() => {
                setAdding(false);
                setEditing(note.id);
              }}
              onDelete={() => {
                remove(note);
              }}
            />
          ),
        )}
      </SettingsGroup>
    </SettingsPage>
  );
}
