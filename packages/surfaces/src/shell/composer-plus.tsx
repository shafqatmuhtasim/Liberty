import { AtIcon, ChipButton, IconButton, Kbd, ListIcon, NavItem, PaperclipIcon, PlusIcon, Popover, XIcon } from "@liberty/ds";
import type { InlineEditorHandle } from "@liberty/ds";
import { useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import type { ComposerToken } from "./chat-draft";
import { useFilePicker } from "./composer-context";
import type { Compose } from "./composer-context";
import type { ComposerMentionsState } from "./composer-mentions";

export interface PlusMenuProps {
  readonly compose: Compose;
  readonly mentions: ComposerMentionsState;
  readonly editor: RefObject<InlineEditorHandle<ComposerToken> | null>;
  readonly busy: boolean;
  /** A temporary chat only takes files: no skills, mentions or Plan. */
  readonly temporary: boolean;
  readonly plan: boolean;
  readonly onPlan: (next: boolean) => void;
}

/**
 * The + in the composer. It opens the things you can add to a message, as labelled rows: a file or image, a mention (@),
 * a skill or command (/), and Plan. / and @ also open on their own when you type them in the box. Choosing a menu hands
 * focus back to the rich editor at the saved caret so you can keep typing; the rest return it to the +.
 */
export function PlusMenu({ compose, mentions, editor, busy, temporary, plan, onPlan }: PlusMenuProps) {
  const [open, setOpen] = useState(false);
  const toText = useRef(false);
  const picker = useFilePicker(compose);
  const close = () => {
    setOpen(false);
  };
  const toTextAfter = (mode: "/" | "@") => {
    toText.current = true;
    close();
    mentions.insertTrigger(mode);
  };

  return (
    <>
      <Popover
        label="Add to message"
        side="top"
        align="start"
        size="sm"
        open={open}
        onOpenChange={setOpen}
        onCloseAutoFocus={(event) => {
          if (!toText.current) return;
          toText.current = false;
          event.preventDefault();
          editor.current?.focus();
        }}
        trigger={<IconButton label="Add to message" icon={<PlusIcon />} shape="square" />}
      >
        <div className="flex flex-col">
          <NavItem
            label="Add a file or image"
            surface="raised"
            icon={<PaperclipIcon />}
            disabled={busy}
            onClick={() => {
              close();
              picker.open();
            }}
          />
          {temporary ? null : (
            <>
              <NavItem
                label="Mention a space, file or connector"
                surface="raised"
                icon={<AtIcon />}
                trailing={<Kbd>@</Kbd>}
                disabled={busy}
                onClick={() => {
                  toTextAfter("@");
                }}
              />
              <NavItem
                label="Skills and commands"
                surface="raised"
                icon={<span className="grid size-4.5 place-items-center text-body leading-none">/</span>}
                trailing={<Kbd>/</Kbd>}
                disabled={busy}
                onClick={() => {
                  toTextAfter("/");
                }}
              />
              <NavItem
                label="Plan"
                surface="raised"
                icon={<ListIcon />}
                pressed={plan}
                trailing={plan ? "On" : null}
                onClick={() => {
                  close();
                  onPlan(!plan);
                }}
              />
            </>
          )}
        </div>
      </Popover>
      {picker.input}
    </>
  );
}

/** A mode that is on, as one small chip in the composer’s bottom row. Pressing it turns the mode off. */
export function ModeChip({ children, label, onRemove }: { children: ReactNode; label: string; onRemove: () => void }) {
  return (
    <ChipButton aria-label={label} onClick={onRemove} className="shrink-0 gap-1.5">
      {children}
      <span aria-hidden="true" className="inline-grid text-ink-3">
        <XIcon size={12} />
      </span>
    </ChipButton>
  );
}
