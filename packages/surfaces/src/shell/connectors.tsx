import { useItems, useLiberty } from "@liberty/client";
import { Button, Card, CheckIcon, CopyIcon, Dot, Field, IconButton, PlusIcon, RefreshIcon, ShieldIcon, SpaceMark, Tile, XIcon, cn, toast } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { testConnector, useConnectorConfigs } from "../shell/settings-api";
import type { ConnectorTestResult, PublicConnectorConfig, PublicConnectorField } from "../shell/settings-api";
import { URGENCIES, URGENCY, sourceLook } from "../shell/signals";
import type { Signal } from "../shell/signals";
import { spaceHue, spaceIcon } from "../shell/space-look";
import { CONNECTOR_NAME, syncConnectors, useSystemStatus } from "../shell/system";
import type { ConnectorStatus } from "../shell/system";
import { hhmm, localDay, useNow } from "../shell/time";
import { WorkbenchSection } from "../shell/workbench";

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
  if (!lastSyncAt) return "Not synced yet";
  const at = Date.parse(lastSyncAt);
  const day = localDay(at) === localDay(now) ? "" : `${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} `;
  return `${day}${hhmm(at)} · ${ago(at, now)}`;
}

/** One hairline-divided line of an opened connector: a quiet term, then its value. */
function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-4 border-t border-line px-5 py-3 text-label max-sheet:px-3.5">
      <dt className="pt-px text-ink-3">{term}</dt>
      <dd className="min-w-0 text-ink-2">{children}</dd>
    </div>
  );
}

/** What each connector brings into Liberty, in one line. */
const BRINGS: Readonly<Record<string, string>> = {
  github: "Issues, pull requests and review requests from your repos.",
  "zitemaker-crm": "Read the pipeline and submit approved leads and drafts to the dashboard.",
  mcp: "Run approved actions from a connected MCP server.",
  zitemaker: "Optional event feed for dashboards with a separate events endpoint.",
  discord: "Messages and mentions from the servers you follow.",
  gmail: "Email that needs you, read and sealed as cards.",
  gcal: "Events and invites from your Google Calendar.",
};

type SaveValues = (values: Readonly<Record<string, string>>) => Promise<unknown>;

/** What sits beside a field's label: where its saved value comes from, or whether live sync needs it. */
function fieldAside(field: PublicConnectorField): string {
  if (field.source === "env") return "From server env";
  if (field.hasValue) return field.secret ? `Saved ${field.preview}` : "Saved";
  return field.requiredForLive ? "Required" : "Optional";
}

/** One value: typed into a field, saved on its own, cleared on its own. A secret is never shown back, only its mask. */
function CredentialField({ field, save }: { field: PublicConnectorField; save: SaveValues }) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);
  const shown = typed ?? (field.secret ? "" : field.value);
  const changed = typed !== null && typed.trim() !== (field.secret ? "" : field.value);

  const write = (value: string, which: "save" | "clear") => {
    setBusy(which);
    save({ [field.key]: value })
      .then(() => {
        setTyped(null);
        toast(which === "clear" ? `${field.label} cleared` : `${field.label} saved`);
      })
      .catch(() => {
        toast("Couldn’t save. Nothing changed.");
      })
      .finally(() => {
        setBusy(null);
      });
  };

  return (
    <form
      aria-label={field.label}
      className="flex min-w-0 flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) write(shown.trim(), "save");
      }}
    >
      <span className="flex items-baseline justify-between gap-3 text-caption">
        <label htmlFor={id} className="truncate text-ink-3">
          {field.label}
        </label>
        <span className={cn("shrink-0 tabular-nums", field.hasValue ? "text-ink-3" : field.requiredForLive ? "text-attention-text" : "text-ink-3")}>{fieldAside(field)}</span>
      </span>
      <span className="flex items-center gap-1.5">
        <Field
          id={id}
          label={field.label}
          type={field.secret ? "password" : "text"}
          autoComplete="off"
          spellCheck={false}
          placeholder={field.secret && field.hasValue ? field.preview : field.placeholder}
          value={shown}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          className="min-w-0 flex-1"
        />
        {changed ? (
          <Button type="submit" variant="primary" size="sm" loading={busy === "save"}>
            Save
          </Button>
        ) : field.source === "settings" ? (
          <Button
            variant="ghost"
            size="sm"
            loading={busy === "clear"}
            onClick={() => {
              write("", "clear");
            }}
          >
            Clear
          </Button>
        ) : null}
      </span>
    </form>
  );
}

/** The connector's brand mark on a crisp square tile. */
function LogoTile({ id }: { id: string }) {
  const Icon = sourceLook(id).icon;
  return (
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-row bg-sunken">
      <Icon size={22} />
    </span>
  );
}

/**
 * One connector in the directory: its mark, its name, one muted line on what it brings in, and at the end a quiet
 * tick when it is connected or a hairline plus when it is not. Nothing else shows until it is pressed.
 */
function ConnectorRow({ id, name, live, open, panelId, onPress }: { id: string; name: string; live: boolean; open: boolean; panelId: string; onPress: () => void }) {
  return (
    <div
      className={cn(
        "overflow-clip rounded-sm transition-[background-color] duration-hover ease-out",
        "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus",
        open && "bg-sunken",
      )}
    >
      <Tile variant="row" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={onPress}>
        <span className="flex min-w-0 items-center gap-3.5">
        <LogoTile id={id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-sm text-ink">{name}</span>
          <span className="block truncate text-caption text-ink-3">{BRINGS[id] ?? `Cards from ${name}.`}</span>
        </span>
        {live ? (
          <span className="inline-grid shrink-0 place-items-center text-positive-text">
            <CheckIcon size={18} label="Connected" />
          </span>
        ) : (
          <span className="grid size-7.5 shrink-0 place-items-center rounded-row bg-sunken text-ink-2">
            <PlusIcon size={14} label="Not connected" />
          </span>
        )}
        </span>
      </Tile>
    </div>
  );
}

/**
 * An opened connector: what it is, whether it is live, a Test that times one round trip and a Sync now, then the hairline
 * rows of its detail (last pull, cursor, webhook, where its cards go) and each credential with its own Save and Clear.
 */
function ConnectorDetail({
  id,
  status,
  config,
  save,
  signals,
  spaces,
  now,
  onClose,
}: {
  id: string;
  status: ConnectorStatus | null;
  config: PublicConnectorConfig | null;
  save: SaveValues;
  signals: readonly Signal[];
  spaces: readonly Item<"space">[];
  now: number;
  onClose: () => void;
}) {
  const store = useLiberty();
  const look = sourceLook(id);
  const name = CONNECTOR_NAME[id] ?? look.name;
  const direct = id === "zitemaker-crm" || id === "mcp";
  const live = (config?.mode ?? status?.mode) === "live";
  const mine = signals.filter((signal) => sourceLook(signal.source).name === look.name);
  const routed = [...new Set(mine.map((signal) => signal.spaceId))];
  const routes = routed.map((spaceId) => (spaceId ? spaces.find((space) => space.id === spaceId) : null));
  const path = webhookPath(id);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<ConnectorTestResult | null>(null);

  const copy = () => {
    const url = `${window.location.origin}${path}`;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        toast("Webhook URL copied");
      })
      .catch(() => {
        toast("Couldn’t copy URL. Select it instead.");
      });
  };

  const test = () => {
    if (!config) return;
    setTesting(true);
    testConnector(config.id)
      .then(setResult)
      .catch((error: unknown) => {
        setResult({ ok: false, id: config.id, mode: config.mode, latencyMs: 0, message: error instanceof Error ? error.message : "No response from server." });
      })
      .finally(() => {
        setTesting(false);
      });
  };

  const sync = () => {
    setSyncing(true);
    void syncConnectors(store).finally(() => {
      setSyncing(false);
    });
  };

  const fields = config?.fields ?? [];

  return (
    <article aria-label={`${name} connector`} className="flex flex-col">
      <div className="flex items-center gap-3.5 px-5 pt-4.5 pb-3 max-sheet:px-3.5">
        <LogoTile id={id} />
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 text-subhead text-ink">
            <span className="truncate">{name}</span>
            {live ? <Dot variant="positive" label={direct ? "Configured" : "Live"} /> : null}
          </h3>
          <p className="mt-0.5 truncate text-caption text-ink-3">{BRINGS[id] ?? `Cards from ${name}.`}</p>
        </div>
        <IconButton label={`Close ${name}`} icon={<XIcon />} onClick={onClose} className="-me-1.5 shrink-0" />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 px-5 pb-4 max-sheet:px-3.5">
        {config ? (
          <Button variant="secondary" size="sm" loading={testing} onClick={test}>
            Test
          </Button>
        ) : null}
        {direct ? null : <Button variant="secondary" size="sm" icon={<RefreshIcon />} loading={syncing} onClick={sync}>
          Sync now
        </Button>}
        <p role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2 ps-1 text-caption">
          {result ? (
            <>
              <Dot variant={result.ok ? "positive" : "attention"} label={result.ok ? "Passed" : "Failed"} />
              <span className={cn("shrink-0 tabular-nums", result.ok ? "text-positive-text" : "text-attention-text")}>
                {result.latencyMs > 0 ? `${result.latencyMs.toLocaleString()} ms` : result.ok ? "OK" : "Failed"}
              </span>
              <span className="min-w-0 truncate text-ink-2" title={result.message}>
                {result.message}
              </span>
            </>
          ) : (
            <span className="text-ink-3">{live ? "Configured" : "Not connected"}</span>
          )}
        </p>
      </div>
      {direct ? (
        <p className="border-t border-line px-5 py-3 text-caption text-ink-2 max-sheet:px-3.5">
          {id === "zitemaker-crm" ? "Use your dashboard’s /mcp address and a dedicated agent key. Give it CRM read access for research and write access for submitting drafts. Approve drafts in Zitemaker and send them in Zoho." : "List the tools Liber may request, separated by commas. Review each action in Activity."}
        </p>
      ) : <dl className="flex flex-col">
        <Row term="Last sync">
          <span className="tabular-nums">{status ? syncWords(status.lastSyncAt, now) : "Offline"}</span>
        </Row>
        <Row term="Cards">
          <span className="tabular-nums">
            {mine.length === 0 ? "No cards" : URGENCIES.map((urgency) => `${String(mine.filter((signal) => signal.urgency === urgency).length)} ${URGENCY[urgency].label}`).join(" · ")}
          </span>
        </Row>
        <Row term="Cursor">
          <span className="block truncate tabular-nums" title={status?.cursor ?? undefined}>
            {status?.cursor ?? "None"}
          </span>
        </Row>
        <Row term="Webhook">
          <span className="flex min-w-0 items-center gap-1">
            <span className="min-w-0 truncate rounded-tag bg-sunken px-2 py-0.5 text-caption text-ink tabular-nums">POST {path}</span>
            <IconButton label={`Copy the ${name} webhook URL`} icon={<CopyIcon />} onClick={copy} />
          </span>
        </Row>
        <Row term="Routes into">
          {routes.length === 0 ? (
            <span className="text-ink-3">None</span>
          ) : (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              {routes.map((space) =>
                space ? (
                  <span key={space.id} className="inline-flex items-center gap-1.5">
                    <SpaceMark name={space.fields.name} icon={spaceIcon(space)} hue={spaceHue(space)} size="xs" />
                    {space.fields.name}
                  </span>
                ) : (
                  <span key="unrouted" className="text-ink-3">
                    Unrouted
                  </span>
                ),
              )}
            </span>
          )}
        </Row>
      </dl>}
      {config ? (
        fields.map((field) => (
          <div key={field.key} className="border-t border-line px-5 py-3.5 max-sheet:px-3.5">
            <CredentialField field={field} save={save} />
          </div>
        ))
      ) : (
        <p className="border-t border-line px-5 py-3.5 text-caption text-ink-3 max-sheet:px-3.5">Server offline. Credentials can’t be edited right now.</p>
      )}
      <p className="border-t border-line px-5 py-3 text-caption text-ink-3 max-sheet:px-3.5">Stored on your server. Secrets show masked.</p>
    </article>
  );
}

/** Connectors: a quiet directory of every mirror, one press to open a connector's detail, one press to pull them all now. */
export function ConnectorsTab({ signals }: { signals: readonly Signal[] }) {
  const store = useLiberty();
  const status = useSystemStatus();
  const { configs, save } = useConnectorConfigs();
  const spaces = useItems("space");
  const now = useNow(30_000);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const panelId = useId();
  const panel = useRef<HTMLElement>(null);
  const known = Object.keys(CONNECTOR_NAME);
  const ids = [...new Set([...known, ...(status?.connectors ?? []).map((each) => each.id), ...configs.map((each) => each.id)])];
  const statusOf = (id: string) => status?.connectors.find((each) => each.id === id) ?? null;
  const configOf = (id: string) => configs.find((each) => each.id === id) ?? null;
  const isLive = (id: string) => (configOf(id)?.mode ?? statusOf(id)?.mode) === "live";
  const live = ids.filter(isLive).length;
  const synced = (status?.connectors ?? []).map((each) => (each.lastSyncAt ? Date.parse(each.lastSyncAt) : 0)).filter((at) => at > 0);
  const last = synced.length > 0 ? Math.max(...synced) : null;
  const unrouted = signals.filter((signal) => signal.spaceId === null).length;
  const opened = openId !== null && ids.includes(openId) ? openId : null;

  useEffect(() => {
    if (opened) panel.current?.scrollIntoView({ block: "nearest" });
  }, [opened]);

  const syncAll = () => {
    setBusy(true);
    void syncConnectors(store).finally(() => {
      setBusy(false);
    });
  };

  const escape = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    setOpenId(null);
  };

  return (
    <div className="flex flex-col gap-9">
      <WorkbenchSection
        title="Connectors"
        description={`${String(live)} of ${String(ids.length)} live · ${last ? `last sync ${hhmm(last)}, ${ago(last, now)}` : "not synced yet"}${unrouted > 0 ? ` · ${String(unrouted)} unrouted` : ""}`}
        actions={
          <Button variant="secondary" size="sm" icon={<RefreshIcon />} loading={busy} onClick={syncAll}>
            Sync all
          </Button>
        }
      >
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 @max-split/horizon:grid-cols-1">
          {ids.map((id) => (
            <ConnectorRow
              key={id}
              id={id}
              name={CONNECTOR_NAME[id] ?? sourceLook(id).name}
              live={isLive(id)}
              open={opened === id}
              panelId={panelId}
              onPress={() => {
                setOpenId(opened === id ? null : id);
              }}
            />
          ))}
        </div>
        {opened ? (
          <Card variant="raised" padding="none" clip asChild>
            <section ref={panel} id={panelId} aria-label="Connector settings" onKeyDown={escape} className="arrive">
              <ConnectorDetail
                key={opened}
                id={opened}
                status={statusOf(opened)}
                config={configOf(opened)}
                save={save}
                signals={signals}
                spaces={spaces}
                now={now}
                onClose={() => {
                  setOpenId(null);
                }}
              />
            </section>
          </Card>
        ) : null}
      </WorkbenchSection>

      <p className="-mt-4 flex items-start gap-1.5 px-1 text-caption text-ink-3">
        <span className="inline-grid shrink-0">
          <ShieldIcon size={14} />
        </span>
        Credentials stay on your server. Webhooks check signatures before accepting a payload. Card text stays sealed and read-only.
      </p>
    </div>
  );
}
