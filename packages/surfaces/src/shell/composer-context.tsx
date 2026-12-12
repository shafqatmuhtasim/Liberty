import { useItem } from "@liberty/client";
import type { ViewContext } from "@liberty/client";
import { Button, ChipButton, DocIcon, IconButton, ImageIcon, PlusIcon, Tooltip, XIcon } from "@liberty/ds";
import type { SpaceId } from "@liberty/domain";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { ACCEPT, IMAGE_NOTE, LIMITS, applyContext, composeMessage, contextChips, crumbWords, honestLine, readAttachment, remainingChars, sizeWords, splitAttached } from "./attachments";
import type { Attachment, ContextPart, PickedFile } from "./attachments";
import { ROOM_NAME, useShell } from "./context";
import type { ActiveRoom } from "./context";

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
  readonly notice: string | null;
}

/** What a message will carry once sent, as the composer shows it, and the one way to take it. */
export interface Compose {
  readonly chips: readonly { readonly part: ContextPart; readonly kind: string; readonly label: string }[];
  readonly removed: boolean;
  readonly files: readonly Attachment[];
  readonly notice: string | null;
  remove(part: ContextPart): void;
  restore(): void;
  add(picked: readonly PickedFile[]): Promise<void>;
  drop(id: string): void;
  caption(id: string, caption: string): void;
  clearNotice(): void;
  /** Takes the chosen context for one message, and resets: files are for this message only, removed context returns. */
  take(text: string): { readonly text: string; readonly context: ViewContext | undefined; readonly attached: boolean };
}

/**
 * The context the owner is choosing for the next message: the room, Space and page Liber is shown (each removable),
 * and files and images added on purpose. Held in memory only, for this conversation, and gone when sent.
 */
export function useComposerContext(scope: string): Compose {
  const { viewContext, temporary } = useShell();
  const space = useItem((viewContext.spaceId ?? "") as SpaceId);
  const spaceName = space?.kind === "space" ? space.fields.name : null;
  const [dropped, setDropped] = useState<Dropped>({ room: viewContext.room, parts: NONE });
  const [held, setHeld] = useState<Held>({ scope, files: [], notice: null });
  const mine = held.scope === scope ? held : { scope, files: [], notice: null };
  const parts = dropped.room === viewContext.room ? dropped.parts : NONE;
  const roomName = isActiveRoom(viewContext.room) ? ROOM_NAME[viewContext.room] : crumbWords(viewContext.room);
  // A temporary chat is never sent the room, and talking inside the Liber room needs no redundant "Liber ×" self-chip.
  const rawChips = temporary ? [] : contextChips(viewContext, roomName, spaceName);
  const all = rawChips.filter((chip) => !(chip.part === "room" && viewContext.room === "liber"));
  const chips = all.filter((chip) => !parts.has(chip.part));

  const update = (next: (current: Held) => Held) => {
    setHeld((now) => next(now.scope === scope ? now : { scope, files: [], notice: null }));
  };

  return {
    chips,
    removed: all.length > chips.length,
    files: mine.files,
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
      for (const file of picked) {
        if (files.length >= LIMITS.files) {
          refused.push(`${file.name}: a message takes up to ${String(LIMITS.files)} attachments.`);
          continue;
        }
        const read = await readAttachment(file, remainingChars(files));
        if (read.ok) files = [...files, read.attachment];
        else refused.push(`${read.name}: ${read.reason}`);
      }
      update((now) => ({ ...now, files, notice: refused.length > 0 ? refused.join(" ") : null }));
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
    take(text) {
      const files = mine.files;
      const context = temporary ? undefined : applyContext(viewContext, parts);
      setHeld({ scope, files: [], notice: null });
      setDropped({ room: viewContext.room, parts: NONE });
      return { text: composeMessage(text, files), context, attached: files.length > 0 };
    },
  };
}

/** A chip that is its own remove key: the words say what it is, and the cross says pressing it takes it off this message. */
function Removable({ remove, name, children, onRemove }: { remove: string; name: string; children: ReactNode; onRemove: () => void }) {
  return (
    <ChipButton variant="line" aria-label={remove} title={name} onClick={onRemove} className="max-w-full min-w-0 gap-1.5">
      {children}
      <span aria-hidden="true" className="inline-grid shrink-0 text-ink-3">
        <XIcon size={12} />
      </span>
    </ChipButton>
  );
}

function ImageRow({ file, compose }: { file: Extract<Attachment, { kind: "image" }>; compose: Compose }) {
  return (
    <li className="flex flex-col gap-1.5 rounded-row bg-sunken px-2.5 py-2">
      <div className="flex min-w-0 items-center gap-1.5 text-caption text-ink-2">
        <span className="inline-grid shrink-0 text-ink-3">
          <ImageIcon size={14} />
        </span>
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
        placeholder="Say what it shows"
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
      <p className="text-caption text-pretty text-ink-3">
        {IMAGE_NOTE} {honestLine(file)}
      </p>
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
  const { chips, files, notice, removed } = compose;
  if (chips.length === 0 && files.length === 0 && !notice && !removed) return null;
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

/** The key that opens the file picker. Choosing is the only way anything is added: nothing is read until you pick it. */
export function AttachButton({ compose, disabled }: { compose: Compose; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Tooltip label="Add a file or image">
        <IconButton
          label="Add a file or image"
          icon={<PlusIcon />}
          disabled={disabled}
          onClick={() => {
            input.current?.click();
          }}
        />
      </Tooltip>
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
    </>
  );
}

/** A sent message's words with what was attached under them as one quiet line each, in place of the attached text itself. */
export function UserWords({ text }: { text: string }) {
  const { words, attached } = splitAttached(text);
  if (attached.length === 0) return text;
  return (
    <>
      {words}
      <span className="mt-2 flex flex-col gap-0.5 text-caption text-ink-3">
        {attached.map((line, index) => (
          <span key={`${String(index)}-${line}`} className="truncate" translate="no">
            {line}
          </span>
        ))}
      </span>
    </>
  );
}
