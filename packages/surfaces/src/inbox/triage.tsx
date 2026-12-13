import { useItems } from "@liberty/client";
import { ArrowLeftIcon, Button, CalendarIcon, ChipButton, Field, FilterIcon, IconButton, InboxIcon, Kbd, NavItem, Pill, Popover, Segmented, ShieldAlertIcon, SpaceMark, ToneTag, XIcon, cn } from "@liberty/ds";
import type { CardId, CardMeta, Item, SpaceId, Urgency } from "@liberty/domain";
import { unsealExternalText } from "@liberty/domain";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useShell } from "../shell/context";
import { InertText } from "../shell/inert-text";
import { Empty, Sep } from "../shell/parts";
import { SOURCE_META, SignalActions, URGENCIES, URGENCY, sourceLook } from "../shell/signals";
import type { Signal } from "../shell/signals";
import { spaceHue, spaceIcon } from "../shell/space-look";
import { hhmm, localDay } from "../shell/time";
import { URGENCY_TONE } from "./urgency";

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
  return <p className="px-2.5 pt-3 pb-1 text-caption text-ink-3 first:pt-0.5">{children}</p>;
}

/** Connector and Space, behind one quiet button: each a row with its live count; a second press lets it go. */
function MoreFilters({ signals, spaces, lens, onLens }: { signals: readonly Signal[]; spaces: readonly Item<"space">[]; lens: Lens; onLens: (lens: Lens) => void }) {
  const count = (keep: (signal: Signal) => boolean) => signals.filter(keep).length;
  const sources = [...Object.values(SOURCE_META).map((look) => look.name), ...signals.map(sourceKey)].filter((name, index, all) => all.indexOf(name) === index);
  const unrouted = count((signal) => signal.spaceId === null);
  const on = lens.source !== null || lens.space !== null;
  return (
    <Popover label="Filter by connector or Space" size="sm" align="end" trigger={<IconButton label="Filter by connector or Space" pressed={on} icon={<FilterIcon />} />}>
      <Popover.Header title="Filter" meta={on ? "Filtered" : "All"} />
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
            icon={<SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="xs" />}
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
      <XIcon size={14} />
    </ChipButton>
  );
}

/**
 * One signal as a line of the queue: the connector's mark, then the sender and urgency, the subject on one line, and
 * the rule and Space under it. The open one sits in a soft fill. Rows are options in a listbox, so arrow keys, J and
 * K walk them.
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
        "flex cursor-pointer items-start gap-3 border-b border-line px-4 py-3 transition-[background-color] duration-hover ease-out focus-visible:-outline-offset-2",
        selected ? "bg-sunken" : "hover-fine:bg-wash",
      )}
    >
      <span aria-hidden="true" className={cn("mt-0.5 inline-grid size-7 shrink-0 place-items-center rounded-control text-ink-2", selected ? "bg-canvas" : "bg-sunken")}>
        <SourceIcon size={15} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2 text-caption text-ink-3">
          <span className="min-w-0 flex-1 truncate text-nav text-ink">{signal.sender ? <InertText text={signal.sender} variant="line" source="From" /> : source.name}</span>
          {signal.event ? <CalendarIcon size={14} label="Has calendar time" /> : null}
        </span>
        <span className="min-w-0 truncate text-body-sm text-ink-2">
          {signal.subject ? <InertText text={signal.subject} variant="line" source="Subject" /> : <span className="text-ink-3">Not synced yet</span>}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-caption text-ink-3">
          <ToneTag tone={URGENCY_TONE[signal.urgency]} size="xs">
            {urgency.label}
          </ToneTag>
          {space ? (
            <span className="inline-flex min-w-0 shrink-0 items-center gap-1 text-ink-2">
              <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="xs" />
              <span className="max-w-28 truncate">{space.fields.name}</span>
            </span>
          ) : null}
          {signal.rule ? <span className="min-w-0 truncate">{signal.rule}</span> : null}
        </span>
      </span>
    </li>
  );
}

/** The subject as a headline: sealed words opened only to be shown, as plain text with nothing that can run or link. */
function SealedHeadline({ signal }: { signal: Signal }) {
  if (!signal.subject) return <h2 className="text-title-sm text-ink-3">Content not synced</h2>;
  return (
    <h2 translate="no" className="text-title-sm text-pretty wrap-break-word text-ink">
      {unsealExternalText(signal.subject).replace(/\s+/g, " ").trim()}
    </h2>
  );
}

/** The reading pane: calm unboxed editorial view on canvas with sender metadata, read-only guard, and primary actions. */
function SignalDetail({ signal, spaceOf, onBack }: { signal: Signal; spaceOf: (id: SpaceId) => Item<"space"> | undefined; onBack: () => void }) {
  const { openSpace } = useShell();
  const urgency = URGENCY[signal.urgency];
  const source = sourceLook(signal.source);
  const SourceIcon = source.icon;
  const space = signal.spaceId ? spaceOf(signal.spaceId) : undefined;
  return (
    <article key={signal.id} aria-label={`${urgency.label}: ${source.name}`} className="arrive mx-auto flex min-h-full w-full max-w-2xl flex-col px-8 py-7 @max-room/horizon:px-5 @max-room-narrow/horizon:py-5">
      <div className="mb-3 @min-split/horizon:hidden">
        <Button variant="ghost" size="xs" icon={<ArrowLeftIcon />} onClick={onBack} className="-ms-2">
          Queue
        </Button>
      </div>

      <header className="flex flex-col gap-3 border-b border-line pb-5">
        <div className="flex flex-wrap items-center gap-2">
          <ToneTag tone={URGENCY_TONE[signal.urgency]}>{urgency.label}</ToneTag>
          {space ? (
            <Pill
              as="button"
              variant="plain"
              leading={<SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="xs" />}
              onClick={() => {
                openSpace(space.id);
              }}
              aria-label={`Open ${space.fields.name}`}
            >
              {space.fields.name}
            </Pill>
          ) : (
            <ToneTag>Unrouted</ToneTag>
          )}
          <span className="ms-auto min-w-0 truncate text-caption text-ink-3">{signal.rule ? `Rule: ${signal.rule}` : "No rule matched"}</span>
        </div>

        <SealedHeadline signal={signal} />

        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-label text-ink-3">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-ink">
            <SourceIcon size={15} />
            {signal.sender ? <InertText text={signal.sender} variant="line" source="From" /> : source.name}
          </span>
          <Sep />
          <span>{urgency.line}</span>
        </p>

        <p className="flex items-center justify-between gap-3 rounded-control bg-sunken px-3.5 py-2 text-caption text-ink-2">
          <span>External content · links disabled · private until pulled in</span>
          <span className="inline-grid shrink-0 text-ink-3" aria-hidden="true">
            <ShieldAlertIcon size={14} />
          </span>
        </p>

        {signal.event ? (
          <p className="flex items-center gap-2 rounded-control bg-tone-blue-bg px-3.5 py-2 text-label text-tone-blue-fg tabular-nums">
            <CalendarIcon size={14} />
            <span>{spanWords(signal.event)}</span>
          </p>
        ) : null}
      </header>

      <div className="py-5 text-body text-ink-2">
        {signal.summary ? <InertText text={signal.summary} source="Summary" variant="plain" /> : <p className="text-label text-ink-3">Sync to load content.</p>}
      </div>

      <div className="border-t border-line pt-4">
        <SignalActions card={signal} />
      </div>

      <p className="mt-auto flex items-center gap-2 pt-6 text-caption text-ink-3">
        <span className="inline-flex items-center gap-1">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd>
        </span>
        next and previous
      </p>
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
    <div className="grid min-h-0 w-full flex-1 grid-cols-[23rem_minmax(0,1fr)] grid-rows-1 @max-room/horizon:grid-cols-[20rem_minmax(0,1fr)] @max-split/horizon:grid-cols-1">
      <section
        aria-label="Signal queue"
        className={cn("flex min-h-0 flex-col overflow-y-auto border-e border-line bg-canvas scrollbar-quiet @max-split/horizon:border-e-0", opened && "@max-split/horizon:hidden")}
      >
        <div className="sticky top-0 z-10 flex flex-col gap-2.5 border-b border-line bg-glass px-4 pt-3.5 pb-3 backdrop-blur-glass">
          <div className="flex items-center justify-between gap-2">
            <Segmented
              label="Urgency"
              value={lens.urgency}
              options={urgencyOptions}
              onValueChange={(value) => {
                setLens({ ...lens, urgency: value === "now" || value === "soon" || value === "fyi" ? value : "all" });
              }}
            />
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-caption text-ink-3 tabular-nums">
                {visible.length}
                {narrowed ? ` / ${String(signals.length)}` : ""}
              </span>
              <MoreFilters signals={signals} spaces={spaces} lens={lens} onLens={setLens} />
            </div>
          </div>
          <Field
            type="search"
            label="Search signals"
            placeholder="Filter queue…"
            autoComplete="off"
            value={lens.query}
            onChange={(event) => {
              setLens({ ...lens, query: event.target.value });
            }}
            className="min-w-0 flex-1"
          />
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
          <Empty icon={<InboxIcon />} title="Inbox is clear" line="Nothing waiting." />
        ) : (
          <Empty icon={<FilterIcon />} title="No matches" line="Try another filter or search.">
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
              icon={<InboxIcon />}
              title={signals.length === 0 ? "Inbox is clear" : "Select a signal"}
              line={signals.length === 0 ? "Nothing waiting." : "Select one from the queue, or press J."}
            />
          </div>
        )}
      </section>
    </div>
  );
}
