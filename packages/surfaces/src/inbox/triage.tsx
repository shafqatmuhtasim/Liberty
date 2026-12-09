import { useItems } from "@liberty/client";
import { Button, ChipButton, Dot, Field, IconButton, Kbd, NavItem, Pill, Popover, Segmented, SpaceOrb, cn } from "@liberty/ds";
import type { CardId, CardMeta, Item, SpaceId, Urgency } from "@liberty/domain";
import { unsealExternalText } from "@liberty/domain";
import { ArrowLeftIcon, CalendarBlankIcon, CircleDashedIcon, FunnelSimpleIcon, ShieldWarningIcon, TrayIcon, XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useShell } from "../shell/context";
import { InertText } from "../shell/inert-text";
import { Empty, Sep, Tag } from "../shell/parts";
import { SOURCE_META, SignalActions, URGENCIES, URGENCY, sourceLook } from "../shell/signals";
import type { Signal } from "../shell/signals";
import { orbOf } from "../shell/space-look";
import { hhmm, localDay } from "../shell/time";

const UNROUTED = "unrouted";

/** What the queue is narrowed to: one urgency, one connector, one Space, and words to look for. */
interface Lens {
  readonly urgency: Urgency | "all";
  readonly source: string | null;
  readonly space: SpaceId | typeof UNROUTED | null;
  readonly query: string;
}

const WIDE: Lens = { urgency: "all", source: null, space: null, query: "" };

const sourceKey = (signal: Signal) => sourceLook(signal.source).name;

/** Everything a search can match on: the connector, the rule, the Space and the card's own words, held in memory only. */
function haystack(signal: Signal, spaceName: string | undefined): string {
  const words = [signal.sender, signal.subject, signal.summary].map((text) => (text ? unsealExternalText(text) : ""));
  return [sourceKey(signal), signal.rule ?? "", spaceName ?? "", URGENCY[signal.urgency].label, ...words].join(" ").toLowerCase();
}

function spanWords(event: NonNullable<CardMeta["event"]>): string {
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  const day = localDay(start) === localDay() ? "Today" : new Date(start).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  return `${day}, ${hhmm(start)}–${hhmm(end)}`;
}

function FilterHead({ children }: { children: ReactNode }) {
  return <p className="px-2.5 pt-3 pb-1 text-caption font-medium text-ink-3 first:pt-0.5">{children}</p>;
}

/** Connector and Space, behind one quiet button: each a row with its live count; a second press lets it go. */
function MoreFilters({ signals, spaces, lens, onLens }: { signals: readonly Signal[]; spaces: readonly Item<"space">[]; lens: Lens; onLens: (lens: Lens) => void }) {
  const count = (keep: (signal: Signal) => boolean) => signals.filter(keep).length;
  const sources = [...Object.values(SOURCE_META).map((look) => look.name), ...signals.map(sourceKey)].filter((name, index, all) => all.indexOf(name) === index);
  const unrouted = count((signal) => signal.spaceId === null);
  const on = lens.source !== null || lens.space !== null;
  return (
    <Popover label="Filter by connector or Space" size="sm" align="end" trigger={<IconButton label="Filter by connector or Space" pressed={on} icon={<FunnelSimpleIcon weight={on ? "fill" : "regular"} />} />}>
      <Popover.Header title="Filter" meta={on ? "1 or more on" : "Everything"} />
      <div className="flex flex-col gap-0.5 px-1.5 pb-2">
        <FilterHead>Connectors</FilterHead>
        {sources.map((name) => {
          const look = Object.values(SOURCE_META).find((each) => each.name === name) ?? sourceLook(name);
          const SourceIcon = look.icon;
          return (
            <NavItem
              key={name}
              label={name}
              icon={<SourceIcon size={16} />}
              current={lens.source === name}
              trailing={count((signal) => sourceKey(signal) === name)}
              onClick={() => {
                onLens({ ...lens, source: lens.source === name ? null : name });
              }}
            />
          );
        })}
        {spaces.length > 0 || unrouted > 0 ? <FilterHead>Spaces</FilterHead> : null}
        {spaces.map((space) => (
          <NavItem
            key={space.id}
            label={space.fields.name}
            icon={<SpaceOrb space={orbOf(space)} size="xs" />}
            current={lens.space === space.id}
            trailing={count((signal) => signal.spaceId === space.id)}
            onClick={() => {
              onLens({ ...lens, space: lens.space === space.id ? null : space.id });
            }}
          />
        ))}
        {unrouted > 0 ? (
          <NavItem
            label="Unrouted"
            icon={<CircleDashedIcon size={16} />}
            current={lens.space === UNROUTED}
            trailing={unrouted}
            onClick={() => {
              onLens({ ...lens, space: lens.space === UNROUTED ? null : UNROUTED });
            }}
          />
        ) : null}
      </div>
    </Popover>
  );
}

/** A filter that is on, as a chip that lets it go. */
function OnChip({ label, onClear }: { label: ReactNode; onClear: () => void }) {
  return (
    <ChipButton onClick={onClear} className="h-7 gap-1.5">
      {label}
      <XIcon size={11} weight="bold" aria-hidden="true" />
    </ChipButton>
  );
}

/**
 * One signal as a line of the queue: the urgency dot, the connector and sender, the subject on one line, and the
 * rule and Space under it. The open one is raised with a dark rule at its edge. Rows are options in a listbox, so
 * arrow keys, J and K walk them.
 */
function SignalRow({
  signal,
  selected,
  onSelect,
  spaceOf,
  rowRef,
}: {
  signal: Signal;
  selected: boolean;
  onSelect: () => void;
  spaceOf: (id: SpaceId) => Item<"space"> | undefined;
  rowRef: (node: HTMLLIElement | null) => void;
}) {
  const urgency = URGENCY[signal.urgency];
  const source = sourceLook(signal.source);
  const SourceIcon = source.icon;
  const space = signal.spaceId ? spaceOf(signal.spaceId) : undefined;
  const press = (event: ReactKeyboardEvent<HTMLLIElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onSelect();
  };
  return (
    <li
      ref={rowRef}
      role="option"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      data-signal={signal.id}
      onClick={onSelect}
      onKeyDown={press}
      className={cn(
        "relative flex cursor-pointer flex-col gap-1 border-b border-line py-3 ps-5.5 pe-4.5 transition-[background-color] duration-hover ease-out focus-visible:-outline-offset-2",
        selected ? "bg-raised" : "hover-fine:bg-wash",
      )}
    >
      <span aria-hidden="true" className={cn("absolute inset-y-2.5 start-0 w-0.75 rounded-e-full bg-ink transition-opacity duration-hover ease-out", selected ? "opacity-100" : "opacity-0")} />
      <span className="flex min-w-0 items-center gap-2 text-caption text-ink-3">
        <Dot variant={urgency.dot} />
        <SourceIcon size={13} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 flex-1 truncate font-medium text-ink-2">{signal.sender ? <InertText text={signal.sender} variant="line" source="From" /> : source.name}</span>
        {signal.event ? <CalendarBlankIcon size={12} aria-label="Has a calendar time" className="shrink-0" /> : null}
        <span className="shrink-0">{urgency.label}</span>
      </span>
      <span className={cn("min-w-0 truncate text-body-sm", selected ? "font-medium text-ink" : "text-ink")}>
        {signal.subject ? <InertText text={signal.subject} variant="line" source="Subject" /> : <span className="text-ink-3">Not synced yet</span>}
      </span>
      {signal.rule || space ? (
        <span className="flex min-w-0 items-center gap-1.5 text-caption text-ink-3">
          {space ? (
            <span className="inline-flex min-w-0 shrink-0 items-center gap-1">
              <SpaceOrb space={orbOf(space)} size="xs" />
              <span className="max-w-28 truncate">{space.fields.name}</span>
            </span>
          ) : null}
          {space && signal.rule ? <Sep /> : null}
          {signal.rule ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              <FunnelSimpleIcon size={11} aria-hidden="true" className="shrink-0" />
              <span className="truncate">{signal.rule}</span>
            </span>
          ) : null}
        </span>
      ) : null}
    </li>
  );
}

/** The subject as a headline: sealed words opened only to be shown, as plain text with nothing that can run or link. */
function SealedHeadline({ signal }: { signal: Signal }) {
  if (!signal.subject) return <h2 className="text-title-sm font-medium tracking-tight text-ink-3">Content not synced</h2>;
  return (
    <h2 translate="no" className="text-title-sm font-medium tracking-tight text-pretty wrap-break-word text-ink">
      {unsealExternalText(signal.subject).replace(/\s+/g, " ").trim()}
    </h2>
  );
}

/** The reading pane: where it came from and where it goes, the card framed as outside words, and the three things you can do. */
function SignalDetail({ signal, spaceOf, onBack }: { signal: Signal; spaceOf: (id: SpaceId) => Item<"space"> | undefined; onBack: () => void }) {
  const { openSpace } = useShell();
  const urgency = URGENCY[signal.urgency];
  const source = sourceLook(signal.source);
  const SourceIcon = source.icon;
  const space = signal.spaceId ? spaceOf(signal.spaceId) : undefined;
  return (
    <article key={signal.id} aria-label={`${urgency.label}: ${source.name}`} className="arrive flex min-h-full flex-col">
      <div className="sticky top-0 z-10 flex min-h-13 flex-wrap items-center gap-2 bg-glass px-8 py-2.5 shadow-rule-bottom backdrop-blur-glass @max-room/horizon:px-5">
        <Button variant="ghost" size="xs" icon={<ArrowLeftIcon />} onClick={onBack} className="-ms-2 @min-split/horizon:hidden">
          Queue
        </Button>
        <span className="inline-flex items-center gap-1.5 text-label font-medium text-ink">
          <SourceIcon size={15} aria-hidden="true" />
          {source.name}
        </span>
        <Sep />
        <Tag tone={urgency.tone}>{urgency.label}</Tag>
        {space ? (
          <Pill
            as="button"
            variant="plain"
            leading={<SpaceOrb space={orbOf(space)} size="sm" />}
            onClick={() => {
              openSpace(space.id);
            }}
            aria-label={`Open ${space.fields.name}`}
          >
            {space.fields.name}
          </Pill>
        ) : (
          <Tag icon={<CircleDashedIcon size={12} />}>Unrouted</Tag>
        )}
        <span className="ms-auto flex min-w-0 items-center gap-2">
          {signal.event ? (
            <Tag icon={<CalendarBlankIcon size={12} />}>
              <span className="tabular-nums">{spanWords(signal.event)}</span>
            </Tag>
          ) : null}
          {signal.rule ? <Tag icon={<FunnelSimpleIcon size={12} />}>{signal.rule}</Tag> : <span className="text-caption text-ink-3">No rule matched</span>}
        </span>
      </div>

      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-8 pt-8 pb-10 @max-room/horizon:px-5">
        <div className="flex flex-col gap-3">
          <SealedHeadline signal={signal} />
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-label text-ink-3">
            <span className="min-w-0 text-ink-2">{signal.sender ? <InertText text={signal.sender} variant="line" source="From" /> : "Sender not synced"}</span>
            <Sep />
            <span>{urgency.line}</span>
          </p>
        </div>

        <div className="overflow-hidden rounded-lg bg-raised shadow-raised">
          <p className="flex items-center gap-2 border-b border-line px-5 py-2 text-caption text-ink-3">
            <ShieldWarningIcon size={13} aria-hidden="true" className="shrink-0" />
            External content · links off · private until you pull it in
          </p>
          <div className="px-5.5 pt-4.5 pb-5.5 max-sheet:px-4">
            {signal.summary ? <InertText text={signal.summary} source="Summary" /> : <p className="text-label text-ink-3">Sync to load the content.</p>}
          </div>
        </div>

        <SignalActions card={signal} />

        <p className="mt-auto flex items-center gap-2 pt-4 text-caption text-ink-3">
          <span className="inline-flex items-center gap-1">
            <Kbd>J</Kbd>
            <Kbd>K</Kbd>
          </span>
          next and previous
        </p>
      </div>
    </article>
  );
}

/** True while you are typing somewhere, so J and K stay letters. */
function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

/**
 * Triage: two panes that each scroll on their own. The queue on the start side, with search, urgency and a filter
 * button over hairline rows (J and K glide through it), and the open card on the rest. On a narrow window the card
 * opens over the queue, with a way back.
 */
export function Triage({ signals, onFocus, footer }: { signals: readonly Signal[]; onFocus: (title: string | null) => void; footer?: ReactNode }) {
  const spaces = useItems("space");
  const [lens, setLens] = useState<Lens>(WIDE);
  const [selectedId, setSelectedId] = useState<CardId | null>(null);
  const [opened, setOpened] = useState(false);
  const rows = useRef(new Map<CardId, HTMLLIElement>());
  const lastIndex = useRef(0);
  const list = useRef<HTMLUListElement>(null);

  const spaceOf = (id: SpaceId) => spaces.find((space) => space.id === id);
  const query = lens.query.trim().toLowerCase();
  const inLens = (signal: Signal, urgency: Lens["urgency"]) =>
    (urgency === "all" || signal.urgency === urgency) &&
    (lens.source === null || sourceKey(signal) === lens.source) &&
    (lens.space === null || (lens.space === UNROUTED ? signal.spaceId === null : signal.spaceId === lens.space)) &&
    (query === "" || haystack(signal, signal.spaceId ? spaceOf(signal.spaceId)?.fields.name : undefined).includes(query));
  const visible = signals.filter((signal) => inLens(signal, lens.urgency));
  // A card you forget or filter away hands the selection to its neighbour, never to nothing.
  const found = visible.findIndex((signal) => signal.id === selectedId);
  const index = found === -1 ? Math.min(lastIndex.current, visible.length - 1) : found;
  const selected = index >= 0 ? visible[index] : undefined;
  const narrowed = lens.urgency !== "all" || lens.source !== null || lens.space !== null || query !== "";
  const spaceName = lens.space === UNROUTED ? "Unrouted" : lens.space ? spaceOf(lens.space)?.fields.name : undefined;

  useEffect(() => {
    if (index >= 0) lastIndex.current = index;
  });

  // Liber hears which card is open by its metadata only. Its words stay sealed until you pull it in.
  const selectedSpace = selected?.spaceId ? spaceOf(selected.spaceId)?.fields.name : undefined;
  const focus = selected
    ? [`${sourceLook(selected.source).name} card`, URGENCY[selected.urgency].label, selected.rule ? `rule “${selected.rule}”` : null, selectedSpace ?? null]
        .filter((part): part is string => part !== null)
        .join(" · ")
    : null;
  useEffect(() => {
    onFocus(focus);
  }, [onFocus, focus]);

  const select = (signal: Signal, focusRow = false) => {
    setSelectedId(signal.id);
    setOpened(true);
    const row = rows.current.get(signal.id);
    row?.scrollIntoView({ block: "nearest" });
    if (focusRow) row?.focus();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      const inList = event.target instanceof Node && list.current?.contains(event.target) === true;
      const step = event.key === "j" || (inList && event.key === "ArrowDown") ? 1 : event.key === "k" || (inList && event.key === "ArrowUp") ? -1 : 0;
      if (step === 0 || visible.length === 0) return;
      event.preventDefault();
      const next = visible[Math.max(0, Math.min(visible.length - 1, (index < 0 ? -1 : index) + step))];
      if (next) select(next, inList);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  });

  const urgencyOptions = [
    { value: "all", label: "All" },
    ...URGENCIES.map((urgency) => {
      const n = signals.filter((signal) => inLens(signal, urgency)).length;
      return {
        value: urgency,
        ariaLabel: `${URGENCY[urgency].label}, ${String(n)}`,
        label: (
          <span className="inline-flex items-center gap-1.5">
            {URGENCY[urgency].label}
            {n > 0 ? <span className="text-caption text-ink-3 tabular-nums">{n}</span> : null}
          </span>
        ),
      };
    }),
  ];

  return (
    <div className="grid min-h-0 w-full flex-1 grid-cols-[25rem_minmax(0,1fr)] grid-rows-1 @max-room/horizon:grid-cols-[22rem_minmax(0,1fr)] @max-split/horizon:grid-cols-1">
      <section
        aria-label="Signal queue"
        className={cn("flex min-h-0 flex-col overflow-y-auto border-e border-line bg-rail scrollbar-quiet @max-split/horizon:border-e-0", opened && "@max-split/horizon:hidden")}
      >
        <div className="sticky top-0 z-10 flex flex-col gap-2.5 bg-glass px-4 pt-3.5 pb-3 shadow-rule-bottom backdrop-blur-glass">
          <div className="flex items-center gap-1.5">
            <Field
              type="search"
              label="Search signals"
              placeholder="Search"
              autoComplete="off"
              value={lens.query}
              onChange={(event) => {
                setLens({ ...lens, query: event.target.value });
              }}
              className="min-w-0 flex-1"
            />
            <MoreFilters signals={signals} spaces={spaces} lens={lens} onLens={setLens} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Segmented
              label="Urgency"
              value={lens.urgency}
              options={urgencyOptions}
              onValueChange={(value) => {
                setLens({ ...lens, urgency: value === "now" || value === "soon" || value === "fyi" ? value : "all" });
              }}
            />
            <span className="shrink-0 text-caption text-ink-3 tabular-nums">
              {visible.length}
              {narrowed ? ` of ${String(signals.length)}` : ""}
            </span>
          </div>
          {lens.source !== null || spaceName !== undefined ? (
            <div className="arrive flex flex-wrap items-center gap-1.5">
              {lens.source !== null ? (
                <OnChip
                  label={lens.source}
                  onClear={() => {
                    setLens({ ...lens, source: null });
                  }}
                />
              ) : null}
              {spaceName !== undefined ? (
                <OnChip
                  label={spaceName}
                  onClear={() => {
                    setLens({ ...lens, space: null });
                  }}
                />
              ) : null}
            </div>
          ) : null}
        </div>

        {visible.length > 0 ? (
          <ul ref={list} role="listbox" aria-label="Signals" className="flex flex-col">
            {visible.map((signal) => (
              <SignalRow
                key={signal.id}
                signal={signal}
                selected={signal.id === selected?.id}
                spaceOf={spaceOf}
                onSelect={() => {
                  select(signal);
                }}
                rowRef={(node) => {
                  if (node) rows.current.set(signal.id, node);
                  else rows.current.delete(signal.id);
                }}
              />
            ))}
          </ul>
        ) : signals.length === 0 ? (
          <Empty icon={<TrayIcon />} title="Inbox zero" line="Nothing waiting on you." />
        ) : (
          <Empty icon={<FunnelSimpleIcon />} title="No matches" line="Try another filter or search.">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setLens(WIDE);
              }}
            >
              Clear filters
            </Button>
          </Empty>
        )}
        {footer ? <div className="mt-auto">{footer}</div> : null}
      </section>

      <section aria-label="Open signal" className={cn("min-h-0 overflow-y-auto bg-canvas scrollbar-quiet", !opened && "@max-split/horizon:hidden")}>
        {selected ? (
          <SignalDetail
            signal={selected}
            spaceOf={spaceOf}
            onBack={() => {
              setOpened(false);
            }}
          />
        ) : (
          <div className="grid min-h-full place-items-center px-6">
            <Empty
              icon={<TrayIcon />}
              title={signals.length === 0 ? "Inbox zero" : "Pick a signal"}
              line={signals.length === 0 ? "Nothing waiting on you." : "Choose one from the queue, or press J."}
            />
          </div>
        )}
      </section>
    </div>
  );
}
