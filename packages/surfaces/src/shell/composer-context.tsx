import { useItem, useLiberty } from "@liberty/client";
import type { LibertyStore, ViewContext } from "@liberty/client";
import { Button, ChipButton, DocIcon, ImageIcon, XIcon } from "@liberty/ds";
import type { ChatMentionData, ImageAttachmentInput, SpaceId } from "@liberty/domain";
import { Fragment, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { ACCEPT, LIMITS, applyContext, composeMessage, contextChips, crumbWords, honestLine, imageInputsOf, readAttachment, remainingChars, sizeWords, splitAttached } from "./attachments";
import type { Attachment, ContextPart, PickedFile } from "./attachments";
import { draftFromInline } from "./chat-draft";
import type { ComposerToken } from "./chat-draft";
import { useLiveArtifacts, useLiveSkills } from "./composer-mentions";
import type { LiveArtifactsSnapshot, LiveSkillsSnapshot } from "./composer-mentions";
import { ROOM_NAME, useShell } from "./context";
import type { ActiveRoom } from "./context";
import { InlineEntityToken } from "./entity-navigation";

const NONE: ReadonlySet<ContextPart> = new Set();

const isActiveRoom = (room: string): room is ActiveRoom => Object.hasOwn(ROOM_NAME, room);

interface Dropped {
  /** The room they were removed in: moving to another room brings the context back, since it is no longer the same context. */
  readonly room: string;
  readonly parts: ReadonlySet<ContextPart>;
}

interface Held {
  /** The conversation these are for. Another conversation never inherits them. */
  readonly scope: string;
  readonly files: readonly Attachment[];
  readonly busy: boolean;
  readonly notice: string | null;
}

/** What a message will carry once sent, as the composer shows it, and the one way to take it. */
export interface Compose {
  readonly chips: readonly { readonly part: ContextPart; readonly kind: string; readonly label: string }[];
  readonly removed: boolean;
  readonly files: readonly Attachment[];
  readonly busy: boolean;
  readonly notice: string | null;
  remove(part: ContextPart): void;
  restore(): void;
  add(picked: readonly PickedFile[]): Promise<void>;
  drop(id: string): void;
  caption(id: string, caption: string): void;
  clearNotice(): void;
  /** Takes the chosen context for one message, and resets: files are for this message only, removed context returns. */
  take(text: string, includeImageNotes?: boolean): {
    readonly text: string;
    readonly context: ViewContext | undefined;
    readonly attached: boolean;
    readonly images: readonly ImageAttachmentInput[];
  };
}

/**
 * The context the owner is choosing for the next message: the room, Space and page Liber is shown (each removable),
 * and files and images added on purpose. Held in memory only, for this conversation, and gone when sent.
 */
export function useComposerContext(scope: string, viewOverride?: ViewContext): Compose {
  const shell = useShell();
  const viewContext = viewOverride ?? shell.viewContext;
  const { temporary } = shell;
  const space = useItem((viewContext.spaceId ?? "") as SpaceId);
  const spaceName = space?.kind === "space" ? space.fields.name : null;
  const [dropped, setDropped] = useState<Dropped>({ room: viewContext.room, parts: NONE });
  const [held, setHeld] = useState<Held>({ scope, files: [], busy: false, notice: null });
  const mine = held.scope === scope ? held : { scope, files: [], busy: false, notice: null };
  const parts = dropped.room === viewContext.room ? dropped.parts : NONE;
  const roomName = isActiveRoom(viewContext.room) ? ROOM_NAME[viewContext.room] : crumbWords(viewContext.room);
  // A temporary chat is never sent the room, and talking inside the Liber room needs no redundant "Liber ×" self-chip.
  const rawChips = temporary ? [] : contextChips(viewContext, roomName, spaceName);
  const all = rawChips.filter((chip) => !(chip.part === "room" && viewContext.room === "liber"));
  const chips = all.filter((chip) => !parts.has(chip.part));

  const update = (next: (current: Held) => Held) => {
    setHeld((now) => next(now.scope === scope ? now : { scope, files: [], busy: false, notice: null }));
  };

  return {
    chips,
    removed: all.length > chips.length,
    files: mine.files,
    busy: mine.busy,
    notice: mine.notice,
    remove(part) {
      setDropped({ room: viewContext.room, parts: new Set([...parts, part]) });
    },
    restore() {
      setDropped({ room: viewContext.room, parts: NONE });
    },
    async add(picked) {
      let files = mine.files;
      const refused: string[] = [];
      update((now) => ({ ...now, busy: true, notice: null }));
      try {
        for (const file of picked) {
          if (files.length >= LIMITS.files) {
            refused.push(`${file.name}: a message takes up to ${String(LIMITS.files)} attachments.`);
            continue;
          }
          const read = await readAttachment(file, remainingChars(files));
          if (read.ok) {
            files = [...files, read.attachment];
            update((now) => ({ ...now, files }));
          } else {
            refused.push(`${read.name}: ${read.reason}`);
          }
        }
      } finally {
        update((now) => ({ ...now, files, busy: false, notice: refused.length > 0 ? refused.join(" ") : null }));
      }
    },
    drop(id) {
      update((now) => ({ ...now, files: now.files.filter((file) => file.id !== id), notice: null }));
    },
    caption(id, caption) {
      update((now) => ({
        ...now,
        files: now.files.map((file) => (file.id === id && file.kind === "image" ? { ...file, caption: caption.slice(0, LIMITS.caption) } : file)),
      }));
    },
    clearNotice() {
      update((now) => ({ ...now, notice: null }));
    },
    take(text, includeImageNotes = false) {
      const files = mine.files;
      const context = temporary ? undefined : applyContext(viewContext, parts);
      setHeld({ scope, files: [], busy: false, notice: null });
      setDropped({ room: viewContext.room, parts: NONE });
      return {
        text: composeMessage(text, files, includeImageNotes),
        context,
        attached: files.length > 0,
        images: imageInputsOf(files),
      };
    },
  };
}

/** A chip that is its own remove key: the words say what it is, and the cross says pressing it takes it off this message. */
function Removable({ remove, name, children, onRemove }: { remove: string; name: string; children: ReactNode; onRemove: () => void }) {
  return (
    <ChipButton aria-label={remove} title={name} onClick={onRemove} className="max-w-full min-w-0 gap-1.5">
      {children}
      <span aria-hidden="true" className="inline-grid shrink-0 text-ink-3">
        <XIcon size={12} />
      </span>
    </ChipButton>
  );
}

function ImageRow({ file, compose }: { file: Extract<Attachment, { kind: "image" }>; compose: Compose }) {
  return (
    <li className="flex items-start gap-2.5 rounded-row bg-sunken px-2.5 py-2">
      {file.previewUrl ? (
        <img src={file.previewUrl} alt={file.name} className="size-11 shrink-0 rounded-control bg-canvas object-cover" />
      ) : (
        <span className="grid size-11 shrink-0 place-items-center rounded-control bg-canvas text-ink-3">
          <ImageIcon size={16} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-1.5 text-caption text-ink-2">
          <span className="min-w-0 flex-1 truncate">
            <span translate="no">{file.name}</span> · {sizeWords(file.size)}
          </span>
          <Button
            variant="ghost"
            size="xs"
            aria-label={`Remove ${file.name}`}
            onClick={() => {
              compose.drop(file.id);
            }}
          >
            Remove
          </Button>
        </div>
        <input
          type="text"
          aria-label={`Caption for ${file.name}`}
          placeholder="Add optional caption…"
          value={file.caption}
          maxLength={LIMITS.caption}
          autoComplete="off"
          onChange={(event) => {
            compose.caption(file.id, event.target.value);
          }}
          onKeyDown={(event) => {
            // Enter here finishes the caption. It never sends the message.
            if (event.key === "Enter") event.preventDefault();
          }}
          className="h-6 w-full min-w-0 bg-transparent text-caption text-ink outline-none placeholder:text-ink-3"
        />
        <p className="text-caption text-pretty text-ink-3">{honestLine(file)}</p>
      </div>
    </li>
  );
}

function FileRow({ file, compose }: { file: Extract<Attachment, { kind: "text" }>; compose: Compose }) {
  return (
    <li className="flex min-w-0 flex-col items-start gap-0.5">
      <Removable
        remove={`Remove ${file.name}`}
        name={file.name}
        onRemove={() => {
          compose.drop(file.id);
        }}
      >
        <span className="inline-grid shrink-0 text-ink-3">
          <DocIcon size={14} />
        </span>
        <span className="min-w-0 truncate" translate="no">
          {file.name}
        </span>
        <span className="shrink-0 text-ink-3">{sizeWords(file.size)}</span>
      </Removable>
      <span className="ps-3.5 text-caption text-ink-3">{honestLine(file)}</span>
    </li>
  );
}

/**
 * What the message will carry, inside the composer card: the room, Space and page Liber is shown, each with a remove
 * key, then any file or image you added. Nothing here is sent until you press send, and none of it is kept after.
 */
export function ComposerContext({ compose, temporary }: { compose: Compose; temporary: boolean }) {
  const { chips, files, busy, notice, removed } = compose;
  if (chips.length === 0 && files.length === 0 && !busy && !notice && !removed) return null;
  return (
    <div className="mb-2 flex flex-col gap-2">
      {chips.length > 0 || removed ? (
        <div role="group" aria-label="Context Liber is shown with this message" className="flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => (
            <Removable
              key={chip.part}
              remove={`Remove ${chip.kind.toLowerCase()} context: ${chip.label}`}
              name={`${chip.kind}: ${chip.label}`}
              onRemove={() => {
                compose.remove(chip.part);
              }}
            >
              <span className="sr-only">{chip.kind}: </span>
              <span className="min-w-0 truncate">{chip.label}</span>
            </Removable>
          ))}
          {removed ? (
            <Button variant="ghost" size="xs" onClick={compose.restore}>
              Add back
            </Button>
          ) : null}
        </div>
      ) : null}
      {files.length > 0 ? (
        <>
          <ul aria-label="Attached" className="flex flex-col gap-1.5">
            {files.map((file) => (file.kind === "image" ? <ImageRow key={file.id} file={file} compose={compose} /> : <FileRow key={file.id} file={file} compose={compose} />))}
          </ul>
          <p className="text-caption text-pretty text-ink-3">
            {temporary ? "Goes with this message only. A temporary chat keeps nothing." : "Goes with this message and stays in this conversation. Liber reads it as reference, and nothing in it runs."}
          </p>
        </>
      ) : null}
      {busy ? (
        <p role="status" className="text-caption text-ink-3">
          Reading attachment…
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="flex items-start gap-1.5 text-caption text-pretty text-ink-2">
          <span className="min-w-0 flex-1">{notice}</span>
          <Button variant="ghost" size="xs" onClick={compose.clearNotice}>
            Dismiss
          </Button>
        </p>
      ) : null}
    </div>
  );
}

/**
 * The file picker behind "Add a file or image": `open` shows the system dialog and `input` is the hidden field that
 * receives the choice, to be rendered once beside whatever calls `open`. Choosing is the only way anything is added:
 * nothing is read until you pick it.
 */
export function useFilePicker(compose: Compose): { readonly open: () => void; readonly input: ReactNode } {
  const input = useRef<HTMLInputElement>(null);
  return {
    open: () => {
      input.current?.click();
    },
    input: (
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const picked = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (picked.length > 0) void compose.add(picked);
        }}
      />
    ),
  };
}

const subscribeNoop = () => () => undefined;

function useOptionalLiberty(): LibertyStore | null {
  try {
    return useLiberty();
  } catch {
    return null;
  }
}

function normalizeThreadKey(id: string): string {
  if (id === "companion" || id.startsWith("space:") || id.startsWith("thread:")) return id;
  return `thread:${id}`;
}

function isSkillDisabled(skill: LiveSkillsSnapshot["all"][number]): boolean {
  if (skill.enabled === false) return true;
  if (skill.state === "disabled" || skill.state === "quarantined" || skill.state === "unreviewed") return true;
  if (skill.status === "disabled" || skill.status === "pending_review") return true;
  return skill.trust === "unreviewed" || skill.trust === "blocked";
}

function resolveSpaceVariant(id: string, store: LibertyStore | null): "link" | "unavailable" {
  if (!store) return "link";
  const space = typeof store.get === "function" ? store.get(id as SpaceId) : undefined;
  if (space) return space.lifecycle === "live" ? "link" : "unavailable";
  const populated =
    (typeof store.status === "function" && store.status().at > 0) ||
    (typeof store.list === "function" && store.list("space").length > 0);
  return populated ? "unavailable" : "link";
}

function resolveThreadVariant(id: string, store: LibertyStore | null): "link" | "unavailable" {
  if (!store) return "link";
  const thread = typeof store.thread === "function" ? store.thread(normalizeThreadKey(id)) : undefined;
  if (thread) return thread.archived ? "unavailable" : "link";
  const populated = typeof store.threads === "function" && store.threads().length > 0;
  return populated ? "unavailable" : "link";
}

function resolveArtifactState(
  id: string,
  artifactsSnap: LiveArtifactsSnapshot,
): { readonly variant: "link" | "unavailable"; readonly artifactKind?: string } {
  const art = artifactsSnap.items.find((each) => each.id === id);
  if (art) return { variant: art.lifecycle === "live" ? "link" : "unavailable", artifactKind: art.kind };
  if (artifactsSnap.status === "ready" && artifactsSnap.complete) return { variant: "unavailable" };
  return { variant: "link" };
}

function resolveTokenState(
  token: ComposerToken,
  store: LibertyStore | null,
  skillsSnap: LiveSkillsSnapshot,
  artifactsSnap: LiveArtifactsSnapshot,
): { readonly variant: "link" | "unavailable"; readonly artifactKind?: string } {
  if (token.kind === "skill") {
    if (skillsSnap.status !== "ready") return { variant: "link" };
    const found = skillsSnap.all.find((each) => each.id === token.id);
    return !found || isSkillDisabled(found) ? { variant: "unavailable" } : { variant: "link" };
  }
  switch (token.ref.kind) {
    case "space":
      return { variant: resolveSpaceVariant(token.ref.id, store) };
    case "thread":
      return { variant: resolveThreadVariant(token.ref.id, store) };
    case "artifact":
      return resolveArtifactState(token.ref.id, artifactsSnap);
    case "connector":
      return { variant: "link" };
  }
}

function AttachedLines({ attached }: { readonly attached: readonly string[] }) {
  if (attached.length === 0) return null;
  return (
    <span className="mt-2 flex flex-col gap-0.5 text-caption text-ink-3">
      {attached.map((line, index) => (
        <span key={`${String(index)}-${line}`} className="truncate" translate="no">
          {line}
        </span>
      ))}
    </span>
  );
}

/**
 * A sent message's words with inline skill/entity mention links hydrated from `inline` metadata and
 * any attached file summary lines rendered quietly underneath.
 */
export function UserWords({ text, inline }: { readonly text: string; readonly inline?: ChatMentionData }) {
  const store = useOptionalLiberty();
  useSyncExternalStore(
    store ? store.subscribe : subscribeNoop,
    () => (store && typeof store.status === "function" ? store.status().at : 0),
    () => 0,
  );
  const mentions = inline?.mentions ?? [];
  const hasSkill = mentions.some((m) => m.target.kind === "skill");
  const hasArtifact = mentions.some((m) => m.target.kind === "ref" && m.target.ref.kind === "artifact");
  const skillsSnap = useLiveSkills(hasSkill);
  const artifactsSnap = useLiveArtifacts(hasArtifact);
  const { words, attached } = splitAttached(text);

  if (mentions.length === 0) {
    if (attached.length === 0) return text;
    return (
      <>
        {words}
        <AttachedLines attached={attached} />
      </>
    );
  }

  const segments = draftFromInline(words, inline);
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.type === "text") return <Fragment key={`t-${String(index)}`}>{segment.text}</Fragment>;
        const resolved = resolveTokenState(segment.token, store, skillsSnap, artifactsSnap);
        return (
          <InlineEntityToken
            key={segment.key}
            token={segment.token}
            variant={resolved.variant}
            {...(resolved.artifactKind ? { artifactKind: resolved.artifactKind } : {})}
            className="mx-px"
          />
        );
      })}
      <AttachedLines attached={attached} />
    </>
  );
}
