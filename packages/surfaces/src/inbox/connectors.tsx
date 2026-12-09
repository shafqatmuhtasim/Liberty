import { useItems, useLiberty } from "@liberty/client";
import { Button, Card, Dot, IconButton, Monogram, SpaceOrb, toast } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { ArrowsClockwiseIcon, CircleDashedIcon, CopyIcon, KeyIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Tag } from "../shell/parts";
import { URGENCIES, URGENCY, sourceLook } from "../shell/signals";
import type { Signal } from "../shell/signals";
import { orbOf } from "../shell/space-look";
import { CONNECTOR_NAME, syncConnectors, useSystemStatus } from "../shell/system";
import type { ConnectorStatus } from "../shell/system";
import { hhmm, localDay, useNow } from "../shell/time";
import { MetricGrid, MetricTile, WorkbenchSection } from "../shell/workbench";

const webhookPath = (id: string) => `/api/v1/webhooks/${encodeURIComponent(id)}`;

function ago(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${String(hours)}h ago`;
  return `${String(Math.round(hours / 24))}d ago`;
}

function syncWords(lastSyncAt: string | null, now: number): string {
  if (!lastSyncAt) return "Not since the server started";
  const at = Date.parse(lastSyncAt);
  const day = localDay(at) === localDay(now) ? "" : `${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} `;
  return `${day}${hhmm(at)} · ${ago(at, now)}`;
}

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-px text-ink-3">{term}</dt>
      <dd className="min-w-0 text-ink-2">{children}</dd>
    </>
  );
}

/** One connector as an instrument card: what it is, live or starter, when it last pulled, where its webhook lands and where its cards go. */
function ConnectorCard({ id, status, signals, spaces, now }: { id: string; status: ConnectorStatus | null; signals: readonly Signal[]; spaces: readonly Item<"space">[]; now: number }) {
  const look = sourceLook(id);
  const Icon = look.icon;
  const name = CONNECTOR_NAME[id] ?? look.name;
  const live = status?.mode === "live";
  const mine = signals.filter((signal) => sourceLook(signal.source).name === look.name);
  const routed = [...new Set(mine.map((signal) => signal.spaceId))];
  const routes = routed.map((spaceId) => (spaceId ? spaces.find((space) => space.id === spaceId) : null));
  const path = webhookPath(id);

  const copy = () => {
    const url = `${window.location.origin}${path}`;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        toast("Webhook URL copied");
      })
      .catch(() => {
        toast("Couldn’t reach the clipboard. Select the URL instead.");
      });
  };

  return (
    <Card padding="none">
      <article aria-label={name} className="flex h-full flex-col">
        <div className="flex items-center gap-3.5 px-5 pt-4.5 pb-4 max-sheet:px-3.5">
          <Monogram size="md">
            <Icon />
          </Monogram>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-body font-medium text-ink">{name}</h3>
            <p className="mt-0.5 text-caption text-ink-3 tabular-nums">
              {mine.length === 0 ? "No cards in the inbox" : URGENCIES.map((urgency) => `${String(mine.filter((signal) => signal.urgency === urgency).length)} ${URGENCY[urgency].label}`).join(" · ")}
            </p>
          </div>
          {live ? (
            <Tag icon={<Dot variant="positive" />}>
              <span className="text-positive-text">Live</span>
            </Tag>
          ) : (
            <Tag>Starter</Tag>
          )}
        </div>
        <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 border-t border-line px-5 py-4 text-label max-sheet:px-3.5">
          <Row term="Last sync">
            <span className="tabular-nums">{status ? syncWords(status.lastSyncAt, now) : "Server hasn’t answered"}</span>
          </Row>
          <Row term="Cursor">
            <span className="block truncate tabular-nums" title={status?.cursor ?? undefined}>
              {status?.cursor ?? "Starts fresh on the next sync"}
            </span>
          </Row>
          <Row term="Webhook">
            <span className="flex min-w-0 items-center gap-1">
              <span className="min-w-0 truncate rounded-xs bg-sunken px-2 py-0.5 text-caption text-ink shadow-hairline tabular-nums">POST {path}</span>
              <IconButton label={`Copy the ${name} webhook URL`} icon={<CopyIcon />} onClick={copy} />
            </span>
          </Row>
          <Row term="Routes into">
            {routes.length === 0 ? (
              <span className="text-ink-3">Nothing routed yet</span>
            ) : (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {routes.map((space) =>
                  space ? (
                    <span key={space.id} className="inline-flex items-center gap-1.5">
                      <SpaceOrb space={orbOf(space)} size="xs" />
                      {space.fields.name}
                    </span>
                  ) : (
                    <span key="unrouted" className="inline-flex items-center gap-1.5 text-ink-3">
                      <CircleDashedIcon size={13} aria-hidden="true" />
                      Unrouted
                    </span>
                  ),
                )}
              </span>
            )}
          </Row>
        </dl>
        <p className="mt-auto flex items-start gap-2 border-t border-line bg-wash px-5 py-3 text-caption text-ink-3 max-sheet:px-3.5">
          <KeyIcon size={13} aria-hidden="true" className="mt-px shrink-0" />
          {live ? "Its key is set on the server. New cards arrive on every sync and by webhook." : "No key on the server yet, so it runs on starter cards. Set its key to go live."}
        </p>
      </article>
    </Card>
  );
}

/** Connectors: every mirror as it stands, with one press to pull them all now. */
export function ConnectorsTab({ signals }: { signals: readonly Signal[] }) {
  const store = useLiberty();
  const status = useSystemStatus();
  const spaces = useItems("space");
  const now = useNow(30_000);
  const [busy, setBusy] = useState(false);
  const known = Object.keys(CONNECTOR_NAME);
  const ids = [...known, ...(status?.connectors ?? []).map((each) => each.id).filter((id) => !known.includes(id))];
  const statusOf = (id: string) => status?.connectors.find((each) => each.id === id) ?? null;
  const live = ids.filter((id) => statusOf(id)?.mode === "live").length;
  const synced = (status?.connectors ?? []).map((each) => (each.lastSyncAt ? Date.parse(each.lastSyncAt) : 0)).filter((at) => at > 0);
  const last = synced.length > 0 ? Math.max(...synced) : null;
  const unrouted = signals.filter((signal) => signal.spaceId === null).length;

  const syncAll = () => {
    setBusy(true);
    void syncConnectors(store).finally(() => {
      setBusy(false);
    });
  };

  return (
    <div className="flex flex-col gap-9">
      <MetricGrid>
        <MetricTile label="Connectors" value={String(ids.length)} caption="Pulled on sync, pushed by webhook" />
        <MetricTile label="Live" value={String(live)} unit={`of ${String(ids.length)}`} caption={live === ids.length ? "Every key is set" : "The rest run on starter cards"} tone={live > 0 ? "positive" : "plain"} />
        <MetricTile label="Starter" value={String(ids.length - live)} caption="No key on the server yet" />
        <MetricTile label="Last sync" value={last ? hhmm(last) : "—"} caption={last ? ago(last, now) : `${String(unrouted)} unrouted ${unrouted === 1 ? "card" : "cards"}`} />
      </MetricGrid>

      <WorkbenchSection
        title="Mirrors"
        description="Read-only copies of the outside. Words are summarised in a sealed box and shown inert; nothing here can act."
        actions={
          <Button variant="primary" size="sm" icon={<ArrowsClockwiseIcon />} loading={busy} onClick={syncAll}>
            Sync all now
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-4 @max-split/horizon:grid-cols-1">
          {ids.map((id) => (
            <ConnectorCard key={id} id={id} status={statusOf(id)} signals={signals} spaces={spaces} now={now} />
          ))}
        </div>
      </WorkbenchSection>

      <p className="flex max-w-prose items-start gap-2.5 rounded-lg bg-sunken px-4.5 py-3.5 text-label text-ink-2 shadow-hairline">
        <ShieldCheckIcon size={16} aria-hidden="true" className="mt-px shrink-0 text-ink-3" />
        <span>Each webhook is checked against its connector’s own signature before anything lands. Whatever arrives is summarised in a sealed box and shown inert, never followed.</span>
      </p>
    </div>
  );
}

