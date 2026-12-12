import { useEffect, useRef, useState } from "react";
import type { ComponentProps, KeyboardEvent, ReactNode, Ref, RefObject } from "react";
import { cn } from "../lib/cn";
import { IconButton } from "./icon-button";
import { MoreIcon, PlusIcon } from "../icons/glyphs";
import { Popover } from "./popover";

export interface RowsProps extends ComponentProps<"ul"> {
  /** Names the list for screen readers, for example "Priorities". */
  label: string;
  /** Rows sit inside something with its own edge (a panel): they get side padding and the first row loses the hairline above it. */
  inset?: boolean;
}

/**
 * A plain list: rows on the page with a hairline between them, no box, no card. Use it for tasks, results and anything
 * that is a line among lines; a Card is for one real object. The first row has its hairline too, under the list's heading.
 */
export function Rows({ label, inset = false, className, ...props }: RowsProps) {
  return <ul aria-label={label} className={cn("@container/rows flex min-w-0 flex-col", inset && "[&>li]:px-3 [&>li:first-child]:shadow-none", className)} {...props} />;
}

export interface RowProps extends Omit<ComponentProps<"li">, "title" | "onClick"> {
  /** What sits before the title: a Check, a dot. */
  leading?: ReactNode;
  /** The words of the row. It takes the room there is and truncates. */
  title: ReactNode;
  /** Quiet words at the end, such as a space and a date. Tabular figures. */
  meta?: ReactNode;
  /**
   * Secondary actions (pin, snooze, archive) as icon buttons. Invisible at rest, they fade in over the meta on hover and
   * when focus is inside the row, so the title never moves. On a touch screen they fold into one "more" button that
   * opens the same actions in a popover.
   */
  actions?: ReactNode;
  /** Names the "more" button on touch, for example "More for Fix the PDF export bug". Defaults to "More actions". */
  actionsLabel?: string;
  /** Keep the meta in view while the actions show: they take their own room before it instead of its place. */
  keepMeta?: boolean;
  /** Makes the title a button that does this. */
  onPress?: () => void;
  /** Mutes the row, for something done. */
  dimmed?: boolean;
  /** The row fades and settles in when it first appears (a new task, a new block), as the message in a chat does. */
  arrive?: boolean;
}

/**
 * Put this on the part of a row's meta that can go when the list is narrow (a phone, the chat drawer), so the title
 * keeps its room: a state, a Space that the reader could open the row to find.
 */
export const ROW_EXTRA = "@max-rows-narrow/rows:hidden";

const FADE = "transition-opacity duration-press ease-out";
const REVEAL = "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100";

/**
 * One 44px line of a Rows list: leading, title, meta, and actions that only show when you reach for them. Only an
 * opacity changes, in 120ms. The row has no surface; the hairline above it is its only structure.
 */
export function Row({ leading, title, meta, actions, actionsLabel = "More actions", keepMeta = false, onPress, dimmed = false, arrive = false, className, ...props }: RowProps) {
  const [menu, setMenu] = useState(false);
  const swap = actions && meta && !keepMeta;
  return (
    <li
      className={cn(
        "group/row relative flex min-h-11 min-w-0 items-center gap-3 text-body-sm shadow-rule",
        arrive && "arrive",
        dimmed ? "text-ink-3" : "text-ink",
        className,
      )}
      {...props}
    >
      {leading}
      {onPress ? (
        <button type="button" onClick={onPress} className="min-w-0 flex-1 truncate rounded-2xs py-2.5 text-start detent-card">
          {title}
        </button>
      ) : (
        <span className="min-w-0 flex-1 truncate py-2.5">{title}</span>
      )}
      {swap ? (
        // Meta and actions share one cell, so the cell is as wide as the wider of the two and nothing moves.
        <span className="grid shrink-0 justify-items-end">
          <span className={cn("col-start-1 row-start-1 flex items-center gap-3.5 text-label text-ink-3 tabular-nums", FADE, "pointer-fine:group-hover/row:opacity-0 pointer-fine:group-focus-within/row:opacity-0")}>
            {meta}
          </span>
          <span data-row-actions="" className={cn("col-start-1 row-start-1 flex items-center gap-0.5 pointer-coarse:hidden", FADE, REVEAL)}>
            {actions}
          </span>
        </span>
      ) : (
        <>
          {actions && keepMeta ? (
            <span data-row-actions="" className={cn("flex shrink-0 items-center gap-0.5 pointer-coarse:hidden", FADE, REVEAL)}>
              {actions}
            </span>
          ) : null}
          {meta ? <span className="flex shrink-0 items-center gap-3.5 text-label text-ink-3 tabular-nums">{meta}</span> : null}
          {actions && !keepMeta ? (
            <span data-row-actions="" className={cn("flex shrink-0 items-center gap-0.5 pointer-coarse:hidden", FADE, REVEAL)}>
              {actions}
            </span>
          ) : null}
        </>
      )}
      {actions ? (
        <span className="hidden shrink-0 pointer-coarse:block">
          <Popover
            label={actionsLabel}
            size="sm"
            align="end"
            open={menu}
            onOpenChange={setMenu}
            trigger={<IconButton label={actionsLabel} icon={<MoreIcon />} shape="square" />}
          >
            <div
              className="flex flex-wrap items-center gap-0.5"
              onClick={() => {
                setMenu(false);
              }}
            >
              {actions}
            </div>
          </Popover>
        </span>
      ) : null}
    </li>
  );
}

const PLUS_ROW = "flex min-h-11 w-full min-w-0 items-center gap-3 rounded-2xs text-start text-body-sm text-ink-3 hover-fine:text-ink detent-card";

export interface PlusRowProps extends Omit<ComponentProps<"li">, "onClick"> {
  /** The words: "Add a task". */
  label: string;
  onPress: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

/** A row that offers to do one more thing: a plus and quiet grey words, under the hairline of the list it ends. */
export function PlusRow({ label, onPress, buttonRef, className, ...props }: PlusRowProps) {
  return (
    <li className={cn("flex min-w-0 shadow-rule", className)} {...props}>
      <button type="button" ref={buttonRef} onClick={onPress} className={PLUS_ROW}>
        <span aria-hidden="true" className="grid size-4.5 shrink-0 place-items-center">
          <PlusIcon size={18} />
        </span>
        <span className="truncate">{label}</span>
      </button>
    </li>
  );
}

export interface AddRowProps extends Omit<ComponentProps<"li">, "children" | "onSubmit"> {
  /** The words at rest and the placeholder once it opens, such as "Add a task". */
  label: string;
  /** Names the text field for screen readers. Defaults to the label. */
  inputLabel?: string;
  /**
   * Called with the trimmed words when Enter is pressed on something. The row clears and stays open for the next one,
   * unless this returns false, which keeps the words where they are.
   */
  onAdd: (text: string) => boolean | void;
  /** Small quiet controls at the end of the open row, such as a time or a length. */
  extra?: ReactNode;
  /** One line under the open row, such as why it cannot be added yet. */
  note?: ReactNode;
  /** Something the row opened (a popover) holds focus, so leaving the field does not close it. */
  holding?: boolean;
  /** Open from outside. Without it the row opens and closes itself. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where focus goes when Escape closes it, if the row is not on screen once closed. */
  returnFocus?: RefObject<HTMLElement | null>;
}

/**
 * "Add a task" as a row. At rest it is a plus and grey words; pressing it turns the same row into a text field in
 * place, with no box and no change in height. Enter adds and stays open for the next one, Escape closes, and leaving
 * it empty closes it. Put it last in a Rows list.
 */
export function AddRow({ label, inputLabel, onAdd, extra, note, holding = false, open, onOpenChange, returnFocus, className, ...props }: AddRowProps) {
  const [inner, setInner] = useState(false);
  const [text, setText] = useState("");
  const rest = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  const isOpen = open ?? inner;

  const change = (next: boolean) => {
    setInner(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!isOpen && restore.current) {
      restore.current = false;
      rest.current?.focus();
    }
  }, [isOpen]);

  if (!isOpen) {
    return <PlusRow buttonRef={rest} label={label} className={className} onPress={() => { change(true); }} {...props} />;
  }

  const submit = () => {
    const words = text.trim();
    if (!words) return;
    if (onAdd(words) !== false) setText("");
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  };
  // Escape from anywhere inside the row (the field, or a control at its end) closes it. A popover it opened is
  // outside the row in the page, so Escape in that closes only the popover.
  const escape = (event: KeyboardEvent<HTMLLIElement>) => {
    if (event.key !== "Escape" || !event.currentTarget.contains(event.target as Node)) return;
    event.preventDefault();
    event.stopPropagation();
    if (returnFocus?.current) returnFocus.current.focus();
    else restore.current = true;
    setText("");
    change(false);
  };

  return (
    <li
      className={cn("group/add shadow-rule", className)}
      onKeyDown={escape}
      onBlur={(event) => {
        if (text.trim() === "" && !holding && !event.currentTarget.contains(event.relatedTarget)) change(false);
      }}
      {...props}
    >
      <div className="flex min-h-11 min-w-0 items-center gap-3">
        <span aria-hidden="true" className="grid size-4.5 shrink-0 place-items-center text-ink-3 group-focus-within/add:text-ink">
          <PlusIcon size={18} />
        </span>
        <input
          autoFocus
          aria-label={inputLabel ?? label}
          placeholder={label}
          autoComplete="off"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={keys}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-body-sm text-ink outline-none placeholder:text-ink-3 pointer-coarse:text-body-lg"
        />
        {extra}
      </div>
      {note ? <div className="pb-2.5 ps-7.5 text-caption">{note}</div> : null}
    </li>
  );
}
