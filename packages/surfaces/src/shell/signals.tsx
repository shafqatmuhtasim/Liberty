import { useCardViews, useCards, useItem, useLiberty } from "@liberty/client";
import { Button, Card, SpaceOrb, cn, toast } from "@liberty/ds";
import type { DotVariant } from "@liberty/ds";
import type { CardMeta, CardView, SpaceId, Urgency } from "@liberty/domain";
import { create, unsealExternalText } from "@liberty/domain";
import {
  ArrowBendDownRightIcon,
  CalendarBlankIcon,
  CheckSquareOffsetIcon,
  DiscordLogoIcon,
  EnvelopeSimpleIcon,
  EraserIcon,
  FunnelSimpleIcon,
  GithubLogoIcon,
  GlobeSimpleIcon,
  PlugIcon,
} from "@phosphor-icons/react";
import type { Icon } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useCommit } from "./actions";
import { useShell } from "./context";
import { InertText } from "./inert-text";
import { Sep, Tag } from "./parts";
import type { TagTone } from "./parts";
import { orbOf } from "./space-look";
import { hhmm, localDay } from "./time";
import { valueWords } from "./words";

/*
 * Signals: the cards connectors bring in from outside, as every room that shows them needs them. The Inbox
 * workbench lists them all; a Space's Signals tab lists its own. Their words stay sealed: shown inert, never obeyed.
 */

/** A card as Liberty holds it: always its metadata, and its words while this device has them in memory. */
export type Signal = CardMeta & Partial<Pick<CardView, "sender" | "subject" | "summary">>;

export interface SourceLook {
  readonly name: string;
  readonly icon: Icon;
}

/** The connectors the surfaces know by sight, by their canonical id. */
export const SOURCE_META: Readonly<Record<"github" | "zitemaker" | "discord" | "gcal" | "gmail", SourceLook>> = {
  github: { name: "GitHub", icon: GithubLogoIcon },
  zitemaker: { name: "Zitemaker", icon: GlobeSimpleIcon },
  discord: { name: "Discord", icon: DiscordLogoIcon },
  gcal: { name: "Google Calendar", icon: CalendarBlankIcon },
  gmail: { name: "Gmail", icon: EnvelopeSimpleIcon },
};

const MATCH: readonly { readonly match: RegExp; readonly id: keyof typeof SOURCE_META }[] = [
  { match: /github/, id: "github" },
  { match: /zitemaker/, id: "zitemaker" },
  { match: /discord/, id: "discord" },
  { match: /gcal|calendar/, id: "gcal" },
  { match: /gmail|mail/, id: "gmail" },
];

/** A connector's name and glyph, from its id. One the surfaces do not know yet keeps its own name and a plug. */
export function sourceLook(source: string): SourceLook {
  const id = source.toLowerCase();
  const known = MATCH.find((each) => each.match.test(id));
  return known ? SOURCE_META[known.id] : { name: valueWords(source), icon: PlugIcon };
}

export interface UrgencyLook {
  readonly label: string;
  readonly tone: TagTone;
  readonly dot: DotVariant;
  readonly rank: number;
  readonly line: string;
}

export const URGENCY: Readonly<Record<Urgency, UrgencyLook>> = {
  now: { label: "Now", tone: "accent", dot: "accent", rank: 0, line: "Needs you now" },
  soon: { label: "Soon", tone: "attention", dot: "attention", rank: 1, line: "Today, when you surface" },
  fyi: { label: "FYI", tone: "plain", dot: "positive", rank: 2, line: "No reply needed" },
};

export const URGENCIES: readonly Urgency[] = ["now", "soon", "fyi"];

/**
 * Every card, most urgent first: the metadata this device keeps, joined with the words it holds in memory. A card
 * whose words are not here yet still shows, and still has all three actions. Pass a space to keep only its cards.
 */
export function useSignals(spaceId?: SpaceId | null): readonly Signal[] {
  const metas = useCards();
  const views = useCardViews();
  const byId = new Map(views.map((view) => [view.id, view]));
  const known = new Set(metas.map((meta) => meta.id));
  const joined: Signal[] = metas.map((meta) => {
    const view = byId.get(meta.id);
    return view ? { ...meta, sender: view.sender, subject: view.subject, summary: view.summary } : meta;
  });
  for (const view of views) if (!known.has(view.id)) joined.push(view);
  return joined
    .filter((signal) => spaceId === undefined || signal.spaceId === spaceId)
    .toSorted((a, b) => URGENCY[a.urgency].rank - URGENCY[b.urgency].rank);
}

const TASK_TITLE_MAX = 140;
const CONFIRM_MS = 3200;

function SpaceMark({ spaceId }: { spaceId: SpaceId }) {
  const space = useItem(spaceId);
  if (!space) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <SpaceOrb space={orbOf(space)} size="xs" />
      {space.fields.name}
    </span>
  );
}

function spanWords(event: NonNullable<CardMeta["event"]>): string {
  const start = Date.parse(event.start);
  const end = Date.parse(event.end);
  const day = localDay(start) === localDay() ? "" : `${new Date(start).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}, `;
  return `${day}${hhmm(start)} to ${hhmm(end)}`;
}

/** What you can do with a signal: pull it into Liber, make a task of it, or forget it everywhere (twice to be sure). */
export function useSignalActions(card: Signal) {
  const store = useLiberty();
  const commit = useCommit();
  const { stream, openLiber } = useShell();
  const [pulling, setPulling] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => {
      setConfirming(false);
    }, CONFIRM_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [confirming]);

  const pull = () => {
    setPulling(true);
    store
      .chat(stream)
      .pull(card.id)
      .then(() => {
        openLiber();
        toast("Pulled in. Liber treats it as outside words and asks before acting.");
      })
      .catch(() => {
        toast("That didn’t reach the server. Try again.");
      })
      .finally(() => {
        setPulling(false);
      });
  };

  const makeTask = () => {
    // Opened here, on your press, as plain text: the title is a string you chose to keep, nothing more.
    const subject = card.subject ? unsealExternalText(card.subject).replace(/\s+/g, " ").trim() : "";
    const title = (subject || `Follow up on ${sourceLook(card.source).name}`).slice(0, TASK_TITLE_MAX);
    void commit(`Task: ${title}`, create("task", card.spaceId, { title, state: "todo", size: "normal", due: null, parent: null }));
  };

  const forget = () => {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    store
      .forget({ kind: "card", id: card.id })
      .then(() => {
        toast("Forgotten everywhere. It won’t come back on the next sync.");
      })
      .catch(() => {
        toast("That didn’t reach the server. Try again.");
      });
  };

  return { pull, pulling, makeTask, forget, confirming };
}

/** The three answers to a signal, in a row. */
export function SignalActions({ card, className }: { card: Signal; className?: string }) {
  const { pull, pulling, makeTask, forget, confirming } = useSignalActions(card);
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Button variant="secondary" size="sm" loading={pulling} icon={<ArrowBendDownRightIcon />} onClick={pull}>
        Pull into Liber
      </Button>
      <Button variant="ghost" size="sm" icon={<CheckSquareOffsetIcon />} onClick={makeTask}>
        Make task
      </Button>
      <span className="flex-1" />
      <Button variant={confirming ? "danger" : "ghost"} size="sm" icon={<EraserIcon />} onClick={forget}>
        {confirming ? "Forget for good" : "Forget"}
      </Button>
    </div>
  );
}

/**
 * One card from outside, whole. Its words are sealed, shown inert and never obeyed; the three things you can do with
 * it are yours alone. Inside a Space, `inSpace` drops the space it belongs to, which you already know.
 */
export function SignalCard({ card, inSpace = false }: { card: Signal; inSpace?: boolean }) {
  const urgency = URGENCY[card.urgency];
  const source = sourceLook(card.source);
  const SourceIcon = source.icon;

  return (
    <article aria-label={`${urgency.label}: ${source.name}`} className="arrive">
      <Card padding="none">
        <div className="flex flex-col gap-3 px-4.5 pt-4 pb-3.5">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-label text-ink-2">
            <Tag tone={urgency.tone}>{urgency.label}</Tag>
            <span className="inline-flex items-center gap-1.5 font-medium text-ink">
              <SourceIcon size={15} aria-hidden="true" />
              {source.name}
            </span>
            {card.spaceId && !inSpace ? (
              <>
                <Sep />
                <SpaceMark spaceId={card.spaceId} />
              </>
            ) : null}
            {card.event ? (
              <>
                <Sep />
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <CalendarBlankIcon size={13} aria-hidden="true" />
                  {spanWords(card.event)}
                </span>
              </>
            ) : null}
          </p>

          {card.sender && card.subject ? (
            <div className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)] gap-x-5 gap-y-1 @max-room-narrow/horizon:grid-cols-1">
              <InertText text={card.sender} source="From" className="bg-transparent px-0 py-0 shadow-none" />
              <InertText text={card.subject} source="Subject" className="bg-transparent px-0 py-0 shadow-none" />
            </div>
          ) : (
            <p className="text-label text-ink-3">Its words aren’t on this device right now. Sync to read them, or act on it as it is.</p>
          )}
          {card.summary ? <InertText text={card.summary} source="Summary, quoted from outside" /> : null}

          <p className="flex items-center gap-1.5 text-caption text-ink-3">
            <FunnelSimpleIcon size={12} aria-hidden="true" />
            {card.rule ? (
              <span>
                Matched rule: <span className="font-medium text-ink-2">{card.rule}</span>
              </span>
            ) : (
              <span>No rule matched, so it waits quietly.</span>
            )}
          </p>
        </div>
        <SignalActions card={card} className="border-t border-line px-3.5 py-2.5" />
      </Card>
    </article>
  );
}
