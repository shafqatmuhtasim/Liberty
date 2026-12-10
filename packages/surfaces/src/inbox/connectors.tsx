import { useItems, useLiberty } from "@liberty/client";
import { Button, Card, Dot, Field, IconButton, Monogram, SpaceOrb, cn, toast } from "@liberty/ds";
import type { Item } from "@liberty/domain";
import { ArrowsClockwiseIcon, CaretDownIcon, CircleDashedIcon, CopyIcon, KeyIcon, LightningIcon, ShieldCheckIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Tag } from "../shell/parts";
import { testConnector, useConnectorConfigs } from "../shell/settings-api";
import type { ConnectorTestResult, PublicConnectorConfig, PublicConnectorField } from "../shell/settings-api";
import { URGENCIES, URGENCY, sourceLook } from "../shell/signals";
import type { Signal } from "../shell/signals";
import { orbOf } from "../shell/space-look";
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

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-px text-ink-3">{term}</dt>
      <dd className="min-w-0 text-ink-2">{children}</dd>
    </>
  );
}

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
        <label htmlFor={id} className="truncate font-medium text-ink-3">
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

/** Presses on these inside the disclosure row work on their own. */
const OWN_CONTROLS = "button, a";

/**
 * The card's foot: whether its credentials are in, and under it when opened, each field with its own Save and Clear
 * and a Test that times one round trip to the connector.
 */
function Credentials({ name, config, live, save }: { name: string; config: PublicConnectorConfig | null; live: boolean; save: SaveValues }) {
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ConnectorTestResult | null>(null);
  const fields = config?.fields ?? [];
  const required = fields.filter((field) => field.requiredForLive);
  const set = required.filter((field) => field.hasValue).length;
  const ready = required.length > 0 && set === required.length;
  const toggle = () => {
    setOpen((last) => !last);
  };
  const pressRow = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest(OWN_CONTROLS)) return;
    toggle();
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

  return (
    <div className={cn("mt-auto border-t border-line transition-[background-color] duration-hover ease-out", open ? "bg-wash" : "")}>
      <div
        onClick={pressRow}
        className="flex min-h-11 cursor-pointer items-center gap-2 py-1.5 ps-5 pe-2.5 text-caption transition-[background-color] duration-hover ease-out hover-fine:bg-wash max-sheet:ps-3.5"
      >
        <KeyIcon size={13} aria-hidden="true" className="shrink-0 text-ink-3" />
        <span className={cn("min-w-0 flex-1 truncate font-medium", ready || live ? "text-ink-2" : "text-ink-3")}>{ready || live ? "Credentials set" : "Configure credentials"}</span>
        {required.length > 0 ? (
          <span className="shrink-0 text-ink-3 tabular-nums">
            {set} of {required.length} required
          </span>
        ) : null}
        <IconButton
          label={open ? `Close ${name} credentials` : `Configure ${name} credentials`}
          aria-expanded={open}
          aria-controls={bodyId}
          icon={<CaretDownIcon className={cn("transition-[rotate] duration-hover ease-out", open && "rotate-180")} />}
          onClick={toggle}
        />
      </div>
      {open ? (
        <div id={bodyId} className="arrive flex flex-col gap-4 px-5 pt-1 pb-4.5 max-sheet:px-3.5">
          {config ? (
            fields.map((field) => <CredentialField key={field.key} field={field} save={save} />)
          ) : (
            <p className="text-caption text-ink-3">Server offline. Credentials can’t be edited right now.</p>
          )}
          {config ? (
            <div className="flex min-w-0 items-center gap-3 border-t border-line pt-3.5">
              <p role="status" aria-live="polite" className="flex min-w-0 flex-1 items-center gap-2 text-caption">
                {result ? (
                  <>
                    <Dot variant={result.ok ? "positive" : "attention"} label={result.ok ? "Passed" : "Failed"} />
                    <span className={cn("shrink-0 font-medium tabular-nums", result.ok ? "text-positive-text" : "text-attention-text")}>
                      {result.latencyMs > 0 ? `${result.latencyMs.toLocaleString()} ms` : result.ok ? "OK" : "Failed"}
                    </span>
                    <span className="min-w-0 truncate text-ink-2" title={result.message}>
                      {result.message}
                    </span>
                  </>
                ) : (
                  <span className="text-ink-3">Stored on your server. Secrets show masked.</span>
                )}
              </p>
              <Button variant="secondary" size="sm" icon={<LightningIcon />} loading={testing} onClick={test}>
                Test
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** One connector as an instrument card: what it is, live or starter, when it last pulled, where its webhook lands and where its cards go. */
function ConnectorCard({
  id,
  status,
  config,
  save,
  signals,
  spaces,
  now,
}: {
  id: string;
  status: ConnectorStatus | null;
  config: PublicConnectorConfig | null;
  save: SaveValues;
  signals: readonly Signal[];
  spaces: readonly Item<"space">[];
  now: number;
}) {
  const look = sourceLook(id);
  const Icon = look.icon;
  const name = CONNECTOR_NAME[id] ?? look.name;
  const live = (config?.mode ?? status?.mode) === "live";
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
              {mine.length === 0 ? "No cards" : URGENCIES.map((urgency) => `${String(mine.filter((signal) => signal.urgency === urgency).length)} ${URGENCY[urgency].label}`).join(" · ")}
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
            <span className="tabular-nums">{status ? syncWords(status.lastSyncAt, now) : "Offline"}</span>
          </Row>
          <Row term="Cursor">
            <span className="block truncate tabular-nums" title={status?.cursor ?? undefined}>
              {status?.cursor ?? "None"}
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
              <span className="text-ink-3">None</span>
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
        <Credentials name={name} config={config} live={live} save={save} />
      </article>
    </Card>
  );
}

/** Connectors: every mirror as it stands, with one press to pull them all now. */
export function ConnectorsTab({ signals }: { signals: readonly Signal[] }) {
  const store = useLiberty();
  const status = useSystemStatus();
  const { configs, save } = useConnectorConfigs();
  const spaces = useItems("space");
  const now = useNow(30_000);
  const [busy, setBusy] = useState(false);
  const known = Object.keys(CONNECTOR_NAME);
  const ids = [...new Set([...known, ...(status?.connectors ?? []).map((each) => each.id), ...configs.map((each) => each.id)])];
  const statusOf = (id: string) => status?.connectors.find((each) => each.id === id) ?? null;
  const configOf = (id: string) => configs.find((each) => each.id === id) ?? null;
  const live = ids.filter((id) => (configOf(id)?.mode ?? statusOf(id)?.mode) === "live").length;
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
      <WorkbenchSection
        title="Connectors"
        description={`${String(live)} of ${String(ids.length)} live · ${last ? `last sync ${hhmm(last)}, ${ago(last, now)}` : "not synced yet"}${unrouted > 0 ? ` · ${String(unrouted)} unrouted` : ""}`}
        actions={
          <Button variant="primary" size="sm" icon={<ArrowsClockwiseIcon />} loading={busy} onClick={syncAll}>
            Sync all
          </Button>
        }
      >
        <div className="grid grid-cols-2 items-start gap-4 @max-split/horizon:grid-cols-1">
          {ids.map((id) => (
            <ConnectorCard key={id} id={id} status={statusOf(id)} config={configOf(id)} save={save} signals={signals} spaces={spaces} now={now} />
          ))}
        </div>
      </WorkbenchSection>

      <p className="-mt-4 flex items-start gap-1.5 px-1 text-caption text-ink-3">
        <ShieldCheckIcon size={13} aria-hidden="true" className="mt-px shrink-0" />
        Credentials stay on your server. Webhooks check signatures before accepting a payload. Card text stays sealed and read-only.
      </p>
    </div>
  );
}

