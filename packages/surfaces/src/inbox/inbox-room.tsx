import { useCardViews, useCards, useLiberty } from "@liberty/client";
import { Button, SceneryTitle, Segmented, toast } from "@liberty/ds";
import type { Urgency } from "@liberty/domain";
import { ArrowsClockwiseIcon, ShieldCheckIcon, TrayIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { RoomHeader } from "../scenery/room-header";
import { TopBar } from "../shell/chrome";
import { useShell } from "../shell/context";
import { Empty, RoomBody, SectionHead, Tally } from "../shell/parts";
import { SignalCard } from "./signal-card";
import type { Signal } from "./signal-card";
import { URGENCIES, URGENCY } from "./sources";

type Filter = Urgency | "all";

/**
 * Every card: the metadata this device keeps, joined with the words it holds in memory. A card whose words are not
 * here yet still shows, and still has all three actions.
 */
function useSignals(): readonly Signal[] {
  const metas = useCards();
  const views = useCardViews();
  const byId = new Map(views.map((view) => [view.id, view]));
  const known = new Set(metas.map((meta) => meta.id));
  const joined: Signal[] = metas.map((meta) => {
    const view = byId.get(meta.id);
    return view ? { ...meta, sender: view.sender, subject: view.subject, summary: view.summary } : meta;
  });
  for (const view of views) if (!known.has(view.id)) joined.push(view);
  return joined.toSorted((a, b) => URGENCY[a.urgency].rank - URGENCY[b.urgency].rank);
}

function SyncButton() {
  const store = useLiberty();
  const [busy, setBusy] = useState(false);
  const sync = () => {
    setBusy(true);
    store
      .syncMirror()
      .then(({ synced, summarized }) => {
        const base = synced === 1 ? "Synced 1 connector" : `Synced ${String(synced)} connectors`;
        toast(summarized > 0 ? `${base} · ${String(summarized)} new` : `${base} · up to date`);
      })
      .catch(() => {
        toast("The connectors didn’t answer. Try again in a moment.");
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Button variant="secondary" size="md" loading={busy} icon={<ArrowsClockwiseIcon />} onClick={sync}>
      Sync connectors
    </Button>
  );
}

/** Inbox: everything outside that wants you, triaged by rules you wrote, as read-only copies Liber never sees unasked. */
export function InboxRoom() {
  const { sceneryFor } = useShell();
  const signals = useSignals();
  const [filter, setFilter] = useState<Filter>("all");
  const count = (urgency: Urgency) => signals.filter((signal) => signal.urgency === urgency).length;
  const now = count("now");
  const groups = (filter === "all" ? URGENCIES : [filter]).map((urgency) => ({ urgency, cards: signals.filter((signal) => signal.urgency === urgency) }));
  const options = [
    { value: "all", label: <span className="tabular-nums">All {signals.length}</span>, ariaLabel: `All, ${String(signals.length)}` },
    ...URGENCIES.map((urgency) => ({
      value: urgency,
      label: (
        <span className="tabular-nums">
          {URGENCY[urgency].label} {count(urgency)}
        </span>
      ),
      ariaLabel: `${URGENCY[urgency].label}, ${String(count(urgency))}`,
    })),
  ];

  return (
    <>
      <RoomHeader
        scenery={sceneryFor("inbox")}
        top={<TopBar room="inbox" />}
        head={
          <>
            <SceneryTitle
              title="Inbox"
              subtitle={now > 0 ? `${String(now)} ${now === 1 ? "thing needs" : "things need"} you now. The rest can wait.` : "Nothing urgent. The rest can wait."}
            />
            <SyncButton />
          </>
        }
      />
      <RoomBody>
        <div className="flex flex-col gap-7">
          <Segmented
            label="Filter by urgency"
            value={filter}
            options={options}
            onValueChange={(value) => {
              setFilter(value === "now" || value === "soon" || value === "fyi" ? value : "all");
            }}
          />
          {signals.length === 0 ? (
            <Empty icon={<TrayIcon />} title="Nothing needs you here" line="Go build something. Sync the connectors, or let new cards land as they arrive." />
          ) : (
            groups.map(({ urgency, cards }) =>
              cards.length > 0 || filter !== "all" ? (
                <section key={urgency} aria-label={URGENCY[urgency].label}>
                  <SectionHead title={URGENCY[urgency].label}>
                    <Tally>{URGENCY[urgency].line}</Tally>
                  </SectionHead>
                  {cards.length > 0 ? (
                    <div className="flex flex-col gap-3">
                      {cards.map((card) => (
                        <SignalCard key={card.id} card={card} />
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg bg-sunken p-4 text-label text-ink-3 shadow-hairline">Nothing here right now.</p>
                  )}
                </section>
              ) : null,
            )
          )}
          <p className="flex items-center gap-2 text-label text-ink-3">
            <ShieldCheckIcon size={15} aria-hidden="true" />
            Cards are read-only copies. Links never open, and Liber only reads one you pull in.
          </p>
        </div>
      </RoomBody>
    </>
  );
}
