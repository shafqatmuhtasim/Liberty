import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { Command, useCommandState } from "cmdk";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import type { ComponentProps, MouseEvent, ReactElement } from "react";
import { cn } from "../lib/cn";
import { Kbd } from "./kbd";

/** How the bar was opened. A key arrives instantly; a pointer gets a short lift. */
export type CommandOrigin = "keyboard" | "pointer";

export interface CommandItem {
  /** What is shown, and what the query is matched against. Keep it unique within the bar. */
  label: string;
  /** Run when the item is chosen with Enter or a click. The bar closes first. */
  onSelect: () => void;
  /** Extra words the query can match, such as "colour" for Colors. */
  keywords?: readonly string[];
  /** A shortcut shown on the right, such as "G T". */
  hint?: string;
  /** The page or place you are already on: it is marked, and still can be chosen. */
  current?: boolean;
}

export interface CommandGroup {
  heading: string;
  items: readonly CommandItem[];
}

/** Whole-word-ish matching: a label that starts with the query first, then one that contains it, then keywords. */
function rank(value: string, search: string, keywords: readonly string[] | undefined): number {
  const query = search.trim().toLowerCase();
  if (!query) return 1;
  const label = value.toLowerCase();
  if (label.startsWith(query)) return 1;
  if (label.includes(query)) return 0.8;
  if (keywords?.some((word) => word.toLowerCase().startsWith(query))) return 0.6;
  if (keywords?.some((word) => word.toLowerCase().includes(query))) return 0.4;
  return 0;
}

interface PanelProps {
  label: string;
  placeholder: string;
  emptyText: string;
  groups: readonly CommandGroup[];
  /** The text in the field to begin with, for a specimen. */
  query?: string;
  onChoose?: (item: CommandItem) => void;
}

/** An empty listbox is invalid, so the empty line is a disabled option: it is read as the result. */
function EmptyOption({ children }: { children: string }) {
  const none = useCommandState((state) => state.filtered.count === 0);
  if (!none) return null;
  return (
    <div role="option" aria-disabled="true" aria-selected="false" className="px-3 py-10 text-center text-body text-ink-3">
      {children}
    </div>
  );
}

/** The field, the grouped list and the key hints. Also shown on its own as a specimen. */
export function CommandBarPanel({ label, placeholder, emptyText, groups, query = "", onChoose }: PanelProps) {
  const [value, setValue] = useState(query);
  return (
    <Command label={label} loop filter={rank} className="flex flex-col overflow-hidden rounded-2xl bg-raised shadow-floating">
      <div className="m-2 flex items-center gap-3 rounded-full bg-sunken px-4">
        <MagnifyingGlassIcon size={18} aria-hidden="true" className="shrink-0 text-ink-3" />
        <Command.Input
          value={value}
          onValueChange={setValue}
          placeholder={placeholder}
          className="h-12 min-w-0 flex-1 bg-transparent text-lead text-ink outline-none"
        />
      </div>
      <Command.List className="max-h-80 scroll-py-2 overflow-y-auto overscroll-contain p-2">
        <EmptyOption>{emptyText}</EmptyOption>
        {groups.map((group) => (
          <Command.Group
            key={group.heading}
            heading={<span className="block px-4 pt-3 pb-1.5 text-caption font-medium text-ink-3">{group.heading}</span>}
          >
            {group.items.map((item) => (
              <Command.Item
                key={item.label}
                value={item.label}
                keywords={[group.heading, ...(item.keywords ?? [])]}
                onSelect={() => onChoose?.(item)}
                className="flex h-10 items-center gap-3 rounded-full px-4 text-body text-ink-2 data-[selected=true]:bg-accent-soft data-[selected=true]:text-ink"
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.current ? <span className="shrink-0 text-caption text-ink-3">Current</span> : null}
                {item.hint ? <Kbd>{item.hint}</Kbd> : null}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
      <div className="flex h-10 items-center gap-5 bg-sunken px-4 text-caption text-ink-3">
        <span className="flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          Move
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Enter</Kbd>
          Open
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>Esc</Kbd>
          Close
        </span>
      </div>
    </Command>
  );
}

export interface CommandBarProps {
  /** Names the dialog for screen readers, for example "Search Liberty". */
  label: string;
  groups: readonly CommandGroup[];
  placeholder?: string;
  /** Shown when nothing matches the query. */
  emptyText?: string;
  /** The element that opens the bar on click, usually a CommandBarField. It must take a ref and spread props. */
  children?: ReactElement;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Controls how a bar opened from outside appears. A trigger or a shortcut sets it by itself. */
  origin?: CommandOrigin;
  /** Listen for Ctrl K and Alt+Space. Turn off on every bar but one, so a key opens a single bar. */
  hotkeys?: boolean;
}

/**
 * A command bar: cmdk inside a Radix Dialog. Ctrl K and Alt+Space open it, and a key opens it
 * instantly. A click on its trigger lifts it in over 180ms; it leaves faster than it arrives.
 * Arrow keys move, Enter chooses, Escape closes and focus goes back to where it was.
 */
export function CommandBar({
  label,
  groups,
  placeholder = "Search",
  emptyText = "Nothing matches that.",
  children,
  open,
  defaultOpen = false,
  onOpenChange,
  origin: forcedOrigin,
  hotkeys = true,
}: CommandBarProps) {
  const [inner, setInner] = useState(defaultOpen);
  const [opened, setOpened] = useState<CommandOrigin>("keyboard");
  const isOpen = open ?? inner;
  const origin = forcedOrigin ?? opened;

  const change = (next: boolean, via?: CommandOrigin) => {
    if (next && via) setOpened(via);
    setInner(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!hotkeys) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const chord = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k";
      const space = event.altKey && !event.ctrlKey && !event.metaKey && event.code === "Space";
      if (!chord && !space) return;
      event.preventDefault();
      setOpened("keyboard");
      setInner(!isOpen);
      onOpenChange?.(!isOpen);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hotkeys, isOpen, onOpenChange]);

  const choose = (item: CommandItem) => {
    change(false);
    item.onSelect();
  };

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(next) => {
        change(next);
      }}
    >
      {children ? (
        <Dialog.Trigger
          asChild
          onClick={(event: MouseEvent) => {
            // A click with no pointer behind it (Enter or Space on the trigger) counts as a key.
            setOpened(event.detail === 0 ? "keyboard" : "pointer");
          }}
        >
          {children}
        </Dialog.Trigger>
      ) : null}
      <Dialog.Portal>
        <Dialog.Overlay
          data-origin={origin}
          className={cn(
            "fixed inset-0 z-(--z-palette) bg-scrim",
            "data-[origin=pointer]:data-[state=open]:animate-scrim-in data-[origin=pointer]:data-[state=closed]:animate-scrim-out",
          )}
        />
        <Dialog.Content
          data-origin={origin}
          aria-describedby={undefined}
          className={cn(
            "fixed inset-x-4 top-1/6 z-(--z-palette) mx-auto max-w-palette",
            "data-[origin=pointer]:data-[state=open]:animate-lift-in data-[origin=pointer]:data-[state=closed]:animate-lift-out",
          )}
        >
          <Dialog.Title className="sr-only">{label}</Dialog.Title>
          <CommandBarPanel label={label} placeholder={placeholder} emptyText={emptyText} groups={groups} onChoose={choose} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface CommandBarFieldProps extends Omit<ComponentProps<"button">, "type"> {
  /** The shortcut named on the right. */
  shortcut?: string;
}

/** A search field that is really a button: it shows the placeholder and the shortcut, and opens the bar. */
export function CommandBarField({ shortcut = "Ctrl K", className, children, ...props }: CommandBarFieldProps) {
  return (
    <button
      type="button"
      aria-keyshortcuts="Control+K"
      className={cn(
        "inline-flex h-10 w-full items-center gap-2.5 rounded-full bg-raised ps-4 pe-2.5 text-body text-ink-3 shadow-field",
        "transition-[box-shadow,color] duration-hover ease-out",
        "hover-fine:shadow-field-hover hover-fine:text-ink-2",
        className,
      )}
      {...props}
    >
      <MagnifyingGlassIcon size={16} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0 flex-1 truncate text-start">{children}</span>
      <Kbd>{shortcut}</Kbd>
    </button>
  );
}
