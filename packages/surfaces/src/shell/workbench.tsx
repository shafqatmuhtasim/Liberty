import { ArrowLeftIcon, Card, IconButton, SearchIcon, Tabs, Tooltip, cn } from "@liberty/ds";
import type { TabItem } from "@liberty/ds";
import type { ReactNode } from "react";
import { SyncPill } from "./chrome";
import { useShell } from "./context";
import { RoomIcon } from "./icons";

/*
 * The workbench: the plain, full-bleed frame of the rooms you work in (Spaces, Learn, Inbox, Settings). No picture,
 * no banner: a slim toolbar that stays put while you scroll, the page's modes as pills under it, and a wide body. The scenic
 * rooms (Today, Lockdown) keep their RoomHeader and RoomBody instead.
 */

/** The root of a workbench room. `flush` fills the window exactly, for a body whose panes scroll on their own. */
export function Workbench({ flush = false, children, className }: { flush?: boolean; children: ReactNode; className?: string }) {
  return <div className={cn("flex w-full flex-col", flush ? "min-h-0 flex-1" : "min-h-full", className)}>{children}</div>;
}

export interface WorkbenchTabs {
  /** Names the tab list for screen readers, such as "Settings sections". */
  readonly label: string;
  readonly items: readonly TabItem[];
  readonly value: string;
  readonly onValueChange: (id: string) => void;
  /** At the end of the tab row: an add-tab button, or a list and board switch. */
  readonly trailing?: ReactNode;
  /** Pairs the tabs with TabPanel regions of the same id. */
  readonly id?: string;
}

export interface WorkbenchHeaderProps {
  readonly title: string;
  /** The room's outline icon before the title, drawn at 16px in quiet ink. Never a tile. */
  readonly icon?: ReactNode;
  /** In place of the icon, drawn as given: a space's own mark at xs. */
  readonly mark?: ReactNode;
  /** A back arrow at the very start, for a page inside a room. */
  readonly back?: { readonly label: string; readonly onClick: () => void };
  /** Sets the icon and title in a quiet chip: for one thing you have open (a space, a track), not a room. */
  readonly chip?: boolean;
  /** Right after the title: a caret that switches to a sibling, such as another track. */
  readonly menu?: ReactNode;
  /** Muted, after a dot: a count you would act on, such as "3 now". Leave it out when it is zero. */
  readonly meta?: ReactNode;
  /** At the end of the row: quiet icon buttons, then at most one labelled primary. */
  readonly actions?: ReactNode;
  /** The page's modes, as pills on a second row. */
  readonly tabs?: WorkbenchTabs;
  readonly className?: string;
}

/**
 * The head of a workbench: a 56px toolbar level with the sidebar's top row, not a title band. The room's outline
 * icon and its name at body size, a muted count after a dot, quiet actions at the end, and the page's modes as pills
 * on a second row. The page's own heading lives in the body, so nothing up here competes with it. It is frosted glass
 * and sticks to the top, so the modes are always one move away.
 */
export function WorkbenchHeader({ title, icon, mark, back, chip = false, menu, meta, actions, tabs, className }: WorkbenchHeaderProps) {
  const { room, go, setSpotlight } = useShell();
  const name = (
    <>
      {mark ? (
        <span aria-hidden="true" className="inline-grid shrink-0">
          {mark}
        </span>
      ) : icon ? (
        <span aria-hidden="true" className="inline-grid shrink-0 text-ink-3 [&_svg]:size-4">
          {icon}
        </span>
      ) : null}
      <h1 className="min-w-0 truncate text-section text-ink">{title}</h1>
    </>
  );
  return (
    <header className={cn("sticky top-0 z-10 shrink-0 bg-glass border-b border-line backdrop-blur-glass", className)}>
      <div className="mx-auto w-full max-w-workbench px-8 @max-room-narrow/horizon:px-4">
        <div className="flex h-12 items-center gap-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {back ? <IconButton label={back.label} icon={<ArrowLeftIcon />} onClick={back.onClick} className="-ms-2.5" /> : null}
            {back && chip ? (
              <span aria-hidden="true" className="text-ink-3">
                /
              </span>
            ) : null}
            {name}
            {menu}
            {meta ? (
              <p className="flex shrink-0 items-center gap-2 text-label text-ink-3 tabular-nums">
                <span aria-hidden="true">·</span>
                {meta}
              </p>
            ) : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-1.5 max-sheet:hidden">{actions}</div> : null}
          <div className="hidden shrink-0 items-center gap-1 max-sheet:flex">
            <SyncPill />
            <IconButton
              label="Search or jump"
              icon={<SearchIcon />}
              onClick={() => {
                setSpotlight(true);
              }}
            />
            {room !== "lockdown" ? (
              <IconButton
                label="Lockdown"
                icon={<RoomIcon room="lockdown" />}
                onClick={() => {
                  go("lockdown");
                }}
              />
            ) : null}
            {room !== "settings" ? (
              <IconButton
                label="Settings"
                icon={<RoomIcon room="settings" />}
                onClick={() => {
                  go("settings");
                }}
              />
            ) : null}
          </div>
        </div>
        {tabs ? (
          <Tabs
            label={tabs.label}
            items={tabs.items}
            value={tabs.value}
            onValueChange={tabs.onValueChange}
            variant="underline"
            rule={false}
            className="-ms-2.5"
            {...(tabs.trailing ? { trailing: tabs.trailing } : {})}
            {...(tabs.id ? { id: tabs.id } : {})}
          />
        ) : null}
      </div>
    </header>
  );
}

/** A quiet icon-only action for a workbench header, named by its tooltip. */
export function HeaderAction({ label, icon, pressed, onClick }: { label: string; icon: ReactNode; pressed?: boolean; onClick: () => void }) {
  return (
    <Tooltip label={label} side="bottom">
      <IconButton label={label} icon={icon} shape="square" onClick={onClick} {...(pressed === undefined ? {} : { pressed })} />
    </Tooltip>
  );
}

/**
 * The body of a workbench: edge to edge up to a comfortable 1536px measure, generous on a wide screen and tight on a
 * narrow one. `flush` gives the whole width and the remaining height to panes that scroll on their own, such as a
 * three-pane inbox or a document beside its outline.
 */
export function WorkbenchBody({ flush = false, children, className }: { flush?: boolean; children: ReactNode; className?: string }) {
  if (flush) return <div className={cn("flex min-h-0 w-full flex-1", className)}>{children}</div>;
  return <div className={cn("mx-auto w-full max-w-workbench px-8 pt-6 pb-20 @max-room-narrow/horizon:px-4 max-sheet:pb-24", className)}>{children}</div>;
}

export interface WorkbenchSectionProps {
  readonly title: string;
  /** A line under the title: what this part is for. */
  readonly description?: ReactNode;
  /** At the end of the title row. */
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}

/** A titled part of a workbench body: the name in Inter at 500, a quiet line under it, and its contents below. */
export function WorkbenchSection({ title, description, actions, children, className }: WorkbenchSectionProps) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col gap-4", className)}>
      <div className="flex min-h-8 items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lead text-ink">{title}</h2>
          {description ? <p className="mt-0.5 max-w-150 text-label text-pretty text-ink-3">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export type MetricTone = "plain" | "accent" | "positive" | "attention";

const TONE_DOT: Readonly<Record<MetricTone, string | null>> = {
  plain: null,
  accent: "bg-accent",
  positive: "bg-positive",
  attention: "bg-attention",
};

export interface MetricTileProps {
  /** What is measured, such as "Open tasks". */
  readonly label: string;
  /** The reading, set in tabular figures. */
  readonly value: ReactNode;
  /** A small unit after the reading, such as "ms" or "of 12". */
  readonly unit?: string;
  /** A quiet line under the reading: what changed, or since when. */
  readonly caption?: ReactNode;
  /** A point of colour by the label: plain has none. */
  readonly tone?: MetricTone;
  /** A Phosphor icon before the label, at 14px. */
  readonly icon?: ReactNode;
  readonly className?: string;
}

/**
 * One reading on an instrument panel: the label small and quiet, the figure large in tabular Inter so a changing
 * number never shifts, a unit set smaller beside it, and a caption under it. A point of blue, emerald or the
 * attention tone by the label says how to read it; there is never a coloured figure.
 */
export function MetricTile({ label, value, unit, caption, tone = "plain", icon, className }: MetricTileProps) {
  const dot = TONE_DOT[tone];
  return (
    <Card padding="none" {...(className ? { className } : {})}>
      <div className="flex min-w-0 flex-col gap-2.5 px-4.5 pt-4 pb-4.5">
        <p className="flex min-w-0 items-center gap-1.5 text-caption text-ink-3">
          {icon ? (
            <span aria-hidden="true" className="inline-grid shrink-0">
              {icon}
            </span>
          ) : null}
          <span className="min-w-0 truncate">{label}</span>
          {dot ? <span aria-hidden="true" className={cn("ms-auto size-1.5 shrink-0 rounded-full", dot)} /> : null}
        </p>
        <p className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate text-title text-ink tabular-nums">{value}</span>
          {unit ? <span className="shrink-0 text-label text-ink-3 tabular-nums">{unit}</span> : null}
        </p>
        {caption ? <p className="truncate text-caption text-ink-3 tabular-nums">{caption}</p> : null}
      </div>
    </Card>
  );
}

/** A row of readings that wraps to two columns, then one, as the room narrows. */
export function MetricGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-4 gap-3 @max-split/horizon:grid-cols-2 @max-room-narrow/horizon:grid-cols-1", className)}>{children}</div>;
}
