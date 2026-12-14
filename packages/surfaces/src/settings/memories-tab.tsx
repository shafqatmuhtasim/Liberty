import { useItems, useLiberty } from "@liberty/client";
import {
  Button,
  ChipButton,
  Field,
  IconButton,
  PlusIcon,
  Select,
  SparkIcon,
  Switch,
  Textarea,
  TrashIcon,
  cn,
  toast,
} from "@liberty/ds";
import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABEL,
  MEMORY_MAX_CHARS,
  archive,
  create,
  edit,
  isMemoryTitle,
} from "@liberty/domain";
import type { IsoDate, Item, MemoryCategory } from "@liberty/domain";
import { useState } from "react";
import { useCommit } from "../shell/actions";
import { useShell } from "../shell/context";
import { GET_TO_KNOW_ME } from "../shell/get-to-know";
import type { PublicLibertySettings, SettingsUpdatePatch } from "../shell/settings-api";
import { FormField, SettingRow, SettingsGroup, SettingsPage } from "./parts";

type TypedMemory = Item<"memory">;
type LegacyNote = Item<"note">;

type MemoryEntry =
  | {
      readonly kind: "memory";
      readonly id: TypedMemory["id"];
      readonly topic: string;
      readonly category: MemoryCategory;
      readonly pinned: boolean;
      readonly body: string;
      readonly needsReview: boolean;
      readonly item: TypedMemory;
    }
  | {
      readonly kind: "note";
      readonly id: LegacyNote["id"];
      readonly topic: string;
      readonly category: MemoryCategory;
      readonly pinned: boolean;
      readonly body: string;
      readonly needsReview: boolean;
      readonly item: LegacyNote;
    };

/** Past this many memories, a search field appears above the list. */
const SEARCH_FROM = 5;

const TITLE_PREFIX = /^Memory\s*[·:]\s*/i;

const CATEGORY_OPTIONS = MEMORY_CATEGORIES.map((value) => ({
  value,
  label: MEMORY_CATEGORY_LABEL[value],
}));

/** A memory's title without its "Memory · " lead, so every row shows only what it is about. */
export const memoryTopic = (title: string): string => title.replace(TITLE_PREFIX, "").trim();

/** The title a legacy note memory is stored under, never prefixed twice. */
export const toMemoryTitle = (topic: string): string => `Memory · ${memoryTopic(topic)}`;

const todayIso = (): IsoDate => new Date().toISOString().slice(0, 10) as IsoDate;

function isCoreEntry(entry: Pick<MemoryEntry, "pinned" | "category">): boolean {
  return entry.pinned || entry.category === "core";
}

function toEntries(memories: readonly TypedMemory[], notes: readonly LegacyNote[]): MemoryEntry[] {
  const list: MemoryEntry[] = [];
  for (const item of memories) {
    if (item.lifecycle !== "live" || item.fields.supersededBy !== null) continue;
    list.push({
      kind: "memory",
      id: item.id,
      topic: memoryTopic(item.fields.topic) || "General",
      category: item.fields.category,
      pinned: item.fields.pinned,
      body: item.body,
      needsReview: item.needsReview,
      item,
    });
  }
  for (const item of notes) {
    if (item.lifecycle !== "live" || !isMemoryTitle(item.fields.title)) continue;
    list.push({
      kind: "note",
      id: item.id,
      topic: memoryTopic(item.fields.title) || "General",
      category: "preference",
      pinned: false,
      body: item.body,
      needsReview: item.needsReview,
      item,
    });
  }
  return list.toSorted((a, b) => {
    const rev = Number(b.needsReview) - Number(a.needsReview);
    if (rev !== 0) return rev;
    const core = Number(isCoreEntry(b)) - Number(isCoreEntry(a));
    if (core !== 0) return core;
    return a.topic.localeCompare(b.topic);
  });
}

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
  readonly initialCategory: MemoryCategory;
  readonly initialPinned: boolean;
  readonly initialBody: string;
  readonly showClassification?: boolean;
  readonly saveLabel: string;
  readonly onSave: (values: {
    readonly topic: string;
    readonly category: MemoryCategory;
    readonly pinned: boolean;
    readonly body: string;
  }) => void;
  readonly onCancel: () => void;
  readonly onDelete?: () => void;
}

/** One memory's topic, classification, and facts, written or rewritten in place. */
function MemoryForm({
  initialTopic,
  initialCategory,
  initialPinned,
  initialBody,
  showClassification = true,
  saveLabel,
  onSave,
  onCancel,
  onDelete,
}: MemoryFormProps) {
  const [topic, setTopic] = useState(initialTopic);
  const [category, setCategory] = useState<MemoryCategory>(initialCategory);
  const [pinned, setPinned] = useState(initialPinned);
  const [body, setBody] = useState(initialBody);
  const length = body.trim().length;
  const ready = memoryTopic(topic) !== "" && length > 0 && length <= MEMORY_MAX_CHARS;

  return (
    <form
      className="flex flex-col gap-4 py-4.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) onSave({ topic: memoryTopic(topic), category, pinned, body: body.trim() });
      }}
    >
      <div className="flex flex-wrap gap-3">
        <div className="min-w-48 flex-1">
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
        </div>
        {showClassification ? (
          <div className="w-40">
            <FormField label="Category">
              {({ id }) => (
                <Select
                  id={id}
                  label="Category"
                  size="sm"
                  value={category}
                  onValueChange={(value) => {
                    setCategory(value as MemoryCategory);
                  }}
                  options={CATEGORY_OPTIONS}
                />
              )}
            </FormField>
          </div>
        ) : null}
      </div>

      {showClassification ? (
        <div className="flex items-center justify-between gap-3">
          <span className="text-label text-ink-2">Pin in Executive Core (always included in full)</span>
          <Switch label="Pin in Executive Core" checked={pinned} onCheckedChange={setPinned} />
        </div>
      ) : null}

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

/** A saved memory at rest: topic, category/core labels, pin/edit/delete actions, facts, and review resolution if needed. */
function MemoryRow({
  entry,
  onEdit,
  onDelete,
  onTogglePin,
  onResolveReview,
}: {
  entry: MemoryEntry;
  onEdit: () => void;
  onDelete: () => void;
  onTogglePin?: () => void;
  onResolveReview: (choice: "keep" | "delete") => void;
}) {
  const core = isCoreEntry(entry);
  return (
    <div className="flex flex-col gap-1.5 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <p className="min-w-0 truncate text-body-sm text-ink">{entry.topic}</p>
          <span className="shrink-0 rounded-tag bg-sunken px-1.5 py-0.5 text-caption text-ink-2">
            {MEMORY_CATEGORY_LABEL[entry.category]}
          </span>
          {core ? <span className="shrink-0 rounded-tag bg-wash px-1.5 py-0.5 text-caption text-ink">Core</span> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Counter length={entry.body.trim().length} className="me-1.5 text-caption" />
          {onTogglePin ? (
            <Button variant="ghost" size="sm" onClick={onTogglePin}>
              {entry.pinned ? "Unpin" : "Pin"}
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={onEdit}>
            Edit
          </Button>
          <IconButton label={`Delete ${entry.topic}`} icon={<TrashIcon />} onClick={onDelete} />
        </div>
      </div>
      <p className="text-label text-pretty break-words whitespace-pre-wrap text-ink-2">{entry.body}</p>
      {entry.needsReview ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-sm bg-sunken px-3 py-2">
          <p className="text-caption text-attention-text">Needs review: a source message was forgotten.</p>
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onResolveReview("keep");
              }}
            >
              Keep
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                onResolveReview("delete");
              }}
            >
              Delete
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Memories: whether Liber consolidates facts on its own, then Executive Core (pinned/core) and Life Map entries,
 * filtered by category and edited in place.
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
  const store = useLiberty();
  const commit = useCommit();
  const typedMemories = useItems("memory");
  const notes = useItems("note");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | "all">("all");
  const [query, setQuery] = useState("");

  const entries = toEntries(typedMemories, notes);
  const needle = query.trim().toLowerCase();
  const shown = entries.filter((entry) => {
    if (categoryFilter !== "all" && entry.category !== categoryFilter) return false;
    if (needle === "") return true;
    return `${entry.topic}\n${entry.body}\n${MEMORY_CATEGORY_LABEL[entry.category]}`.toLowerCase().includes(needle);
  });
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

  const remove = (entry: MemoryEntry) => {
    setEditing(null);
    void commit(`Deleted memory “${entry.topic}”`, archive(entry.item));
  };

  const resolveReview = (entry: MemoryEntry, choice: "keep" | "delete") => {
    void store.resolveReview(entry.id, choice).catch(() => {
      toast("Couldn’t resolve review. Try again.");
    });
  };

  return (
    <SettingsPage
      title="Memories"
      line="Facts Liber carries into Executive Core and Life Map."
      actions={
        <Button variant="primary" size="sm" icon={<PlusIcon />} disabled={adding} onClick={startAdding}>
          Add memory
        </Button>
      }
    >
      <SettingsGroup title="Capture">
        <SettingRow
          title="Auto-save memories"
          description="Let Liber consolidate durable facts during and after chats. When off, you can still ask Liber to remember something."
          control={<Switch label="Auto-save memories" checked={autoMemory} disabled={settings === null || saving} onCheckedChange={toggleAuto} />}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Saved"
        aside={<span>{entries.length} saved</span>}
        note={`Pinned memories stay in Executive Core up to ${String(MEMORY_MAX_CHARS)} characters each; unpinned ones stay indexed in Life Map.`}
      >
        {adding ? (
          <MemoryForm
            initialTopic=""
            initialCategory="preference"
            initialPinned={false}
            initialBody=""
            saveLabel="Save"
            onCancel={() => {
              setAdding(false);
            }}
            onSave={({ topic, category, pinned, body }) => {
              void commit(
                `Saved memory “${topic}”`,
                create(
                  "memory",
                  null,
                  {
                    topic,
                    category,
                    pinned,
                    confidence: "stated",
                    validFrom: todayIso(),
                    supersededBy: null,
                  },
                  body,
                ),
              );
              setAdding(false);
            }}
          />
        ) : null}

        {entries.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 py-3">
            <ChipButton
              variant="line"
              aria-pressed={categoryFilter === "all"}
              onClick={() => {
                setCategoryFilter("all");
              }}
            >
              All
            </ChipButton>
            {MEMORY_CATEGORIES.map((cat) => (
              <ChipButton
                key={cat}
                variant="line"
                aria-pressed={categoryFilter === cat}
                onClick={() => {
                  setCategoryFilter(cat);
                }}
              >
                {MEMORY_CATEGORY_LABEL[cat]}
              </ChipButton>
            ))}
          </div>
        ) : null}

        {entries.length > SEARCH_FROM ? (
          <div className="pb-3">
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

        {entries.length === 0 && !adding ? (
          <div className="flex flex-col gap-3.5 py-4">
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

        {entries.length > 0 && shown.length === 0 ? (
          <p className="py-4 text-label text-pretty text-ink-3">
            {query.trim() ? `No memories match “${query.trim()}”.` : "No memories in this category yet."}
          </p>
        ) : null}

        {shown.map((entry) =>
          editing === entry.id ? (
            <MemoryForm
              key={entry.id}
              initialTopic={entry.topic}
              initialCategory={entry.category}
              initialPinned={entry.pinned}
              initialBody={entry.body}
              showClassification={entry.kind === "memory"}
              saveLabel="Save"
              onCancel={() => {
                setEditing(null);
              }}
              onDelete={() => {
                remove(entry);
              }}
              onSave={({ topic, category, pinned, body }) => {
                if (entry.kind === "memory") {
                  void commit(`Saved memory “${topic}”`, edit(entry.item, { topic, category, pinned }, body));
                } else {
                  void commit(`Saved memory “${topic}”`, edit(entry.item, { title: toMemoryTitle(topic) }, body));
                }
                setEditing(null);
              }}
            />
          ) : (
            <MemoryRow
              key={entry.id}
              entry={entry}
              onEdit={() => {
                setAdding(false);
                setEditing(entry.id);
              }}
              onDelete={() => {
                remove(entry);
              }}
              {...(entry.kind === "memory"
                ? {
                    onTogglePin: () => {
                      const nextPinned = !entry.pinned;
                      void commit(
                        `${nextPinned ? "Pinned" : "Unpinned"} “${entry.topic}”`,
                        edit(entry.item, { pinned: nextPinned }),
                      );
                    },
                  }
                : {})}
              onResolveReview={(choice) => {
                resolveReview(entry, choice);
              }}
            />
          ),
        )}
      </SettingsGroup>
    </SettingsPage>
  );
}
