import { useCards, useItem, useLiberty } from "@liberty/client";
import { Button, Card, IconButton, SceneryTitle, Segmented, SpaceOrb, toast } from "@liberty/ds";
import type { CardMeta, SpaceId, Urgency } from "@liberty/domain";
import { ArrowBendDownRightIcon, CalendarBlankIcon, EraserIcon, TrayIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { RoomHeader } from "../scenery/room-header";
import { TopBar } from "../shell/chrome";
import { useShell } from "../shell/context";
import { Empty, RoomBody, Sep, Tag } from "../shell/parts";
import type { TagTone } from "../shell/parts";
import { orbOf } from "../shell/space-look";
import { hhmm } from "../shell/time";
import { valueWords } from "../shell/words";

type Filter = Urgency | "all";

const URGENCY: Readonly<Record<Urgency, { readonly label: string; readonly tone: TagTone; readonly rank: number }>> = {
  now: { label: "Now", tone: "accent", rank: 0 },
  soon: { label: "Soon", tone: "attention", rank: 1 },
  fyi: { label: "FYI", tone: "plain", rank: 2 },
};

const FILTERS: readonly { readonly value: Filter; readonly label: string }[] = [
  { value: "all", label: "All" },
  { value: "now", label: "Now" },
  { value: "soon", label: "Soon" },
  { value: "fyi", label: "FYI" },
];

function SpaceTag({ spaceId }: { spaceId: SpaceId }) {
  const space = useItem(spaceId);
  if (!space) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <SpaceOrb space={orbOf(space)} size="xs" />
      {space.fields.name}
    </span>
  );
}

/** One read-only card from outside. Pulling it in shows it to Liber, which then asks before acting on anything. */
function SignalCard({ card }: { card: CardMeta }) {
  const store = useLiberty();
  const { stream, openLiber } = useShell();
  const [busy, setBusy] = useState(false);
  const urgency = URGENCY[card.urgency];
  const pull = () => {
    setBusy(true);
    void store
      .chat(stream)
      .pull(card.id)
      .then(() => {
        openLiber();
        toast("Pulled in. Liber will ask before acting on it.");
      })
      .catch(() => {
        toast("That didn’t reach the server. Try again.");
      })
      .finally(() => {
        setBusy(false);
      });
  };
  const forget = () => {
    void store
      .forget({ kind: "card", id: card.id })
      .then(() => {
        toast("Forgotten everywhere.");
      })
      .catch(() => {
        toast("That didn’t reach the server. Try again.");
      });
  };
  return (
    <div className="arrive">
      <Card padding="md">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-ink-2">
              <Tag tone={urgency.tone}>{urgency.label}</Tag>
              <span className="font-medium text-ink">{valueWords(card.source)}</span>
              {card.spaceId ? (
                <>
                  <Sep />
                  <SpaceTag spaceId={card.spaceId} />
                </>
              ) : null}
            </p>
            <p className="mt-2 text-caption text-ink-3">{card.rule ? `Flagged by your rule “${card.rule}”` : "No rule matched, so it waits quietly."}</p>
            {card.event ? (
              <p className="mt-1.5 flex items-center gap-1.5 text-caption text-ink-2 tabular-nums">
                <CalendarBlankIcon size={13} aria-hidden="true" />
                {hhmm(Date.parse(card.event.start))} to {hhmm(Date.parse(card.event.end))}
              </p>
            ) : null}
          </div>
          <IconButton label="Forget this card" icon={<EraserIcon />} onClick={forget} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button variant="secondary" size="sm" loading={busy} icon={<ArrowBendDownRightIcon size={14} />} onClick={pull}>
            Pull into Liber
          </Button>
        </div>
      </Card>
    </div>
  );
}

/** Everything outside that wants you, as read-only copies. Liber only sees one if you pull it in. */
export function InboxRoom() {
  const { sceneryFor } = useShell();
  const cards = useCards();
  const [filter, setFilter] = useState<Filter>("all");
  const shown = cards.filter((card) => filter === "all" || card.urgency === filter).toSorted((a, b) => URGENCY[a.urgency].rank - URGENCY[b.urgency].rank);
  const now = cards.filter((card) => card.urgency === "now").length;
  return (
    <>
      <RoomHeader
        scenery={sceneryFor("inbox")}
        top={<TopBar room="inbox" />}
        head={<SceneryTitle title="Inbox" subtitle={now > 0 ? `${String(now)} ${now === 1 ? "thing needs" : "things need"} you now. The rest can wait.` : "Nothing urgent. The rest can wait."} />}
      />
      <RoomBody>
        <div className="flex max-w-2xl flex-col gap-3.5">
          <Segmented
            label="Filter by urgency"
            value={filter}
            options={FILTERS}
            onValueChange={(value) => {
              setFilter(FILTERS.find((option) => option.value === value)?.value ?? "all");
            }}
            className="self-start"
          />
          {shown.length > 0 ? (
            <div className="flex flex-col gap-2.5">
              {shown.map((card) => (
                <SignalCard key={card.id} card={card} />
              ))}
            </div>
          ) : (
            <Empty icon={<TrayIcon />} title="Nothing needs you here" line="Go build something. New cards land here as they arrive." />
          )}
          <p className="text-label text-ink-3">Cards are read-only copies. Links never open, and Liber only acts on one if you pull it in.</p>
        </div>
      </RoomBody>
    </>
  );
}
