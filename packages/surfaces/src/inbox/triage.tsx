import { useItems } from "@liberty/client";
import { Button, Dot, Field, Kbd, NavItem, Pill, Segmented, SpaceOrb, Tile, cn } from "@liberty/ds";
import type { CardId, CardMeta, Item, SpaceId, Urgency } from "@liberty/domain";
import { unsealExternalText } from "@liberty/domain";
import { ArrowLeftIcon, CalendarBlankIcon, CircleDashedIcon, FunnelSimpleIcon, ShieldCheckIcon, ShieldWarningIcon, StackSimpleIcon, TrayIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useShell } from "../shell/context";
import { InertText } from "../shell/inert-text";
import { Empty, Tag } from "../shell/parts";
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

function RailHead({ children }: { children: ReactNode }) {
  return <h3 className="px-2.5 pt-5 pb-1.5 text-caption font-medium text-ink-3 first:pt-1">{children}</h3>;
}

/** The left pane: urgency, connector and Space, each a row with its live count; a second press on a row lets it go. */
function FilterRail({ signals, spaces, lens, onLens }: { signals: readonly Signal[]; spaces: readonly Item<"space">[]; lens: Lens; onLens: (lens: Lens) => void }) {
  const count = (keep: (signal: Signal) => boolean) => signals.filter(keep).length;
  const sources = [...Object.values(SOURCE_META).map((look) => look.name), ...signals.map(sourceKey)].filter((name, index, all) => all.indexOf(name) === index);
  const unrouted = count((signal) => signal.spaceId === null);
  return (
    <nav aria-label="Filter the inbox" className="flex min-h-full flex-col gap-0.5 px-3 pt-4 pb-4">
      <RailHead>Urgency</RailHead>
      <NavItem
        label="All signals"
        icon={<StackSimpleIcon size={16} />}
        current={lens.urgency === "all"}
        trailing={signals.length}
        onClick={() => {
          onLens({ ...lens, urgency: "all" });
        }}
      />
      {URGENCIES.map((urgency) => (
        <NavItem
          key={urgency}
          label={URGENCY[urgency].label}
          icon={<Dot variant={URGENCY[urgency].dot} />}
          current={lens.urgency === urgency}
          trailing={count((signal) => signal.urgency === urgency)}
          onClick={() => {
            onLens({ ...lens, urgency: lens.urgency === urgency ? "all" : urgency });
          }}
        />
      ))}

      <RailHead>Connectors</RailHead>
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

      {spaces.length > 0 || unrouted > 0 ? <RailHead>Spaces</RailHead> : null}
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

      <p className="mt-auto flex items-start gap-2 px-2.5 pt-8 text-caption text-ink-3">
        <ShieldCheckIcon size={14} aria-hidden="true" className="mt-px shrink-0" />
        <span>Read-only · Liber never sees unpulled cards</span>
      </p>
    </nav>
  );
}

/** One signal in the queue: urgency, connector and sender on top, the subject in one line, and where it was routed. */
function SignalRow({ signal, selected, onSelect, spaceOf, rowRef }: { signal: Signal; selected: boolean; onSelect: () => void; spaceOf: (id: SpaceId) => Item<"space"> | undefined; rowRef: (node: HTMLButtonElement | null) => void }) {
  const urgency = URGENCY[signal.urgency];
  const source = sourceLook(signal.source);
  const SourceIcon = source.icon;
  const space = signal.spaceId ? spaceOf(signal.spaceId) : undefined;
  return (
    <li>
      <Tile ref={rowRef} selected={selected} aria-current={selected ? "true" : undefined} data-signal={signal.id} onClick={onSelect}>
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="flex min-w-0 items-center gap-2 text-caption text-ink-3">
            <Dot variant={urgency.dot} />
            <SourceIcon size={13} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 flex-1 font-medium text-ink-2">{signal.sender ? <InertText text={signal.sender} variant="line" source="From" /> : source.name}</span>
            <span className="shrink-0">{urgency.label}</span>
          </span>
          <span className={cn("min-w-0 text-body-sm", selected ? "font-medium text-ink" : "text-ink")}>
            {signal.subject ? <InertText text={signal.subject} variant="line" source="Subject" /> : <span className="text-ink-3">Words not on this device yet</span>}
          </span>
          {signal.rule || space || signal.event ? (
            <span className="flex min-w-0 items-center gap-1.5 text-caption text-ink-3">
              {signal.rule ? (
                <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-sunken px-1.75 py-px shadow-hairline">
                  <FunnelSimpleIcon size={11} aria-hidden="true" className="shrink-0" />
                  <span className="truncate">{signal.rule}</span>
                </span>
              ) : null}
              {signal.event ? <CalendarBlankIcon size={12} aria-label="Has a calendar time" className="shrink-0" /> : null}
              {space ? (
                <span className="ms-auto inline-flex shrink-0 items-center gap-1">
                  <SpaceOrb space={orbOf(space)} size="xs" />
                  <span className="max-w-24 truncate">{space.fields.name}</span>
                </span>
              ) : null}
            </span>
          ) : null}
        </span>
      </Tile>
    </li>
  );
}

/** The subject as a headline: sealed words opened only to be shown, as plain text with nothing that can run or link. */
function SealedHeadline({ signal }: { signal: Signal }) {
  if (!signal.subject) return <h2 className="text-title-sm font-medium tracking-tight text-ink-3">Its words aren’t on this device right now</h2>;
  return (
    <h2 translate="no" className="text-title-sm font-medium tracking-tight text-pretty wrap-break-word text-ink">
      {unsealExternalText(signal.subject).replace(/\s+/g, " ").trim()}
    </h2>
  );
}

/** The right pane: where it came from and where it goes, the card framed as outside words, and the three things you can do. */
function SignalDetail({ signal, spaceOf, onBack }: { signal: Signal; spaceOf: (id: SpaceId) => Item<"space"> | undefined; onBack: () => void }) {
  const { openSpace } = useShell();
  const urgency = URGENCY[signal.urgency];
  const source = sourceLook(signal.source);
  const SourceIcon = source.icon;
  const space = signal.spaceId ? spaceOf(signal.spaceId) : undefined;
  return (
    <article aria-label={`${urgency.label}: ${source.name}`} className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 bg-glass px-7 py-3 shadow-rule-bottom backdrop-blur-glass @max-room/horizon:px-5">
        <Button variant="ghost" size="xs" icon={<ArrowLeftIcon />} onClick={onBack} className="@min-split/horizon:hidden">
          Queue
        </Button>
        <span className="inline-flex items-center gap-1.5 text-label font-medium text-ink">
          <SourceIcon size={16} aria-hidden="true" />
          {source.name}
        </span>
        <Tag tone={urgency.tone}>{urgency.label}</Tag>
        {space ? (
          <Pill
            as="button"
            variant="solid"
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
        {signal.rule ? <Tag icon={<FunnelSimpleIcon size={12} />}>{signal.rule}</Tag> : <Tag>No rule matched</Tag>}
        {signal.event ? (
          <Tag icon={<CalendarBlankIcon size={12} />}>
            <span className="tabular-nums">{spanWords(signal.event)}</span>
          </Tag>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-5 px-7 pt-6 pb-8 @max-room/horizon:px-5">
        <div className="overflow-hidden rounded-xl bg-raised shadow-floating">
          <p className="flex items-center gap-2 border-b border-line bg-sunken px-5 py-2 text-caption text-ink-3">
            <ShieldWarningIcon size={13} aria-hidden="true" className="shrink-0" />
            <span>External copy · links never auto-open, and nothing in it is followed</span>
          </p>
          <div className="flex flex-col gap-5 px-6 pt-5.5 pb-6 max-sheet:px-4">
            <SealedHeadline signal={signal} />
            <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2 text-label">
              <dt className="text-ink-3">From</dt>
              <dd className="min-w-0 text-ink-2">{signal.sender ? <InertText text={signal.sender} variant="line" source="From" /> : "Not on this device"}</dd>
              <dt className="text-ink-3">Connector</dt>
              <dd className="text-ink-2">{source.name}</dd>
              <dt className="text-ink-3">Triage</dt>
              <dd className="text-ink-2">{urgency.line}</dd>
            </dl>
            {signal.summary ? (
              <InertText text={signal.summary} source="Summary, quoted from outside" />
            ) : (
              <p className="rounded-sm bg-sunken px-3 py-2.5 text-label text-ink-3 shadow-hairline">Sync the connectors to bring its words back. You can still act on it as it is.</p>
            )}
          </div>
          <SignalActions card={signal} className="border-t border-line bg-wash px-5 py-3" />
        </div>
        <p className="flex items-center gap-2 text-caption text-ink-3">
          <span className="inline-flex items-center gap-1">
            <Kbd>J</Kbd>
            <Kbd>K</Kbd>
          </span>
          move through the queue. Pull into Liber is the only way its words reach a model.
        </p>
      </div>
    </article>
  );
}

const URGENCY_OPTIONS = [{ value: "all", label: "All" }, ...URGENCIES.map((urgency) => ({ value: urgency, label: URGENCY[urgency].label }))];

/** True while you are typing somewhere, so J and K stay letters. */
function typing(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

/**
 * Triage: three panes that each scroll on their own. Filters on the left, the queue in the middle (J and K glide
 * through it), and the open card on the right. On a narrow window the filters fold into the queue's head and the
 * card opens over the queue, with a way back.
 */
export function Triage({ signals, onFocus }: { signals: readonly Signal[]; onFocus: (title: string | null) => void }) {
  const spaces = useItems("space");
  const [lens, setLens] = useState<Lens>(WIDE);
  const [selectedId, setSelectedId] = useState<CardId | null>(null);
  const [opened, setOpened] = useState(false);
  const rows = useRef(new Map<CardId, HTMLButtonElement>());
  const lastIndex = useRef(0);
  const list = useRef<HTMLUListElement>(null);

  const spaceOf = (id: SpaceId) => spaces.find((space) => space.id === id);
  const query = lens.query.trim().toLowerCase();
  const visible = signals.filter(
    (signal) =>
      (lens.urgency === "all" || signal.urgency === lens.urgency) &&
      (lens.source === null || sourceKey(signal) === lens.source) &&
      (lens.space === null || (lens.space === UNROUTED ? signal.spaceId === null : signal.spaceId === lens.space)) &&
      (query === "" || haystack(signal, signal.spaceId ? spaceOf(signal.spaceId)?.fields.name : undefined).includes(query)),
  );
  // A card you forget or filter away hands the selection to its neighbour, never to nothing.
  const found = visible.findIndex((signal) => signal.id === selectedId);
  const index = found === -1 ? Math.min(lastIndex.current, visible.length - 1) : found;
  const selected = index >= 0 ? visible[index] : undefined;
  const narrowed = lens.urgency !== "all" || lens.source !== null || lens.space !== null || query !== "";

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

  const select = (signal: Signal, focus = false) => {
    setSelectedId(signal.id);
    setOpened(true);
    const row = rows.current.get(signal.id);
    row?.scrollIntoView({ block: "nearest" });
    if (focus) row?.focus();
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

  return (
    <div className="grid min-h-0 w-full flex-1 grid-cols-[14.5rem_24rem_minmax(0,1fr)] grid-rows-1 @max-room/horizon:grid-cols-[13rem_20rem_minmax(0,1fr)] @max-split/horizon:grid-cols-1">
      <aside aria-label="Filters" className="min-h-0 overflow-y-auto border-e border-line bg-rail scrollbar-quiet @max-split/horizon:hidden">
        <FilterRail signals={signals} spaces={spaces} lens={lens} onLens={setLens} />
      </aside>

      <section aria-label="Signal queue" className={cn("flex min-h-0 flex-col overflow-y-auto border-e border-line scrollbar-quiet @max-split/horizon:border-e-0", opened && "@max-split/horizon:hidden")}>
        <div className="sticky top-0 z-10 flex flex-col gap-2.5 bg-glass px-3 pt-3 pb-2.5 shadow-rule-bottom backdrop-blur-glass">
          <Field
            type="search"
            label="Search signals"
            placeholder="Search source, rule, Space or words"
            autoComplete="off"
            value={lens.query}
            onChange={(event) => {
              setLens({ ...lens, query: event.target.value });
            }}
            className="w-full"
          />
          <div className="hidden @max-split/horizon:block">
            <Segmented
              label="Urgency"
              value={lens.urgency}
              options={URGENCY_OPTIONS}
              onValueChange={(value) => {
                setLens({ ...lens, urgency: value === "now" || value === "soon" || value === "fyi" ? value : "all" });
              }}
            />
          </div>
          <p className="flex items-center justify-between gap-3 px-1 text-caption text-ink-3">
            <span className="tabular-nums">
              {visible.length} of {signals.length} · most urgent first
            </span>
            {narrowed ? (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  setLens(WIDE);
                }}
              >
                Clear filters
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1">
                <Kbd>J</Kbd>
                <Kbd>K</Kbd>
              </span>
            )}
          </p>
        </div>
        {visible.length > 0 ? (
          <ul ref={list} aria-label="Signals" className="flex flex-col gap-2 px-3 pt-3 pb-6">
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
          <Empty icon={<TrayIcon />} title="Nothing needs you here" line="Go build something. Sync the connectors, or let new cards land as they arrive." />
        ) : (
          <Empty icon={<FunnelSimpleIcon />} title="Nothing matches" line="Loosen a filter or clear the search.">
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
              line={signals.length === 0 ? "Nothing from outside is waiting on you. Rules keep watching while you work." : "Choose one from the queue, or press J to start at the top."}
            />
          </div>
        )}
      </section>
    </div>
  );
}
