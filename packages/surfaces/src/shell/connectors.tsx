import { useItems, useLiberty } from "@liberty/client";
import type { Item } from "@liberty/domain";
import {
  ArrowLeftIcon,
  Button,
  Card,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  Dot,
  ExternalIcon,
  Field,
  IconButton,
  PlusIcon,
  RefreshIcon,
  Segmented,
  ShieldIcon,
  SpaceMark,
  Tile,
  cn,
  toast,
} from "@liberty/ds";
import { useEffect, useId, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { textDraft } from "./chat-draft";
import { connectorProfile } from "./connector-catalog";
import { useOptionalShell } from "./context";
import {
  completeConnectorOAuth,
  fetchConnectorSkills,
  pollConnectorOAuth,
  startConnectorOAuth,
  testConnector,
  useConnectorConfigs,
} from "./settings-api";
import type {
  ConnectorOAuthStartResult,
  ConnectorSkillSummary,
  ConnectorTestResult,
  PublicConnectorConfig,
  PublicConnectorField,
} from "./settings-api";
import { URGENCIES, URGENCY, sourceLook } from "./signals";
import type { Signal } from "./signals";
import { spaceHue, spaceIcon } from "./space-look";
import { CONNECTOR_NAME, syncConnectors, useSystemStatus } from "./system";
import type { ConnectorStatus } from "./system";
import { hhmm, localDay, useNow } from "./time";
import { WorkbenchSection } from "./workbench";

const webhookPath = (id: string) => `/api/v1/webhooks/${encodeURIComponent(id)}`;

const DIRECT_CONNECTORS: ReadonlySet<string> = new Set(["zitemaker-crm", "mcp"]);

const CONNECTOR_SKILL_TERMS: Readonly<Record<string, readonly string[]>> = {
  github: ["github", "release", "pull request", "issue"],
  gmail: ["gmail", "email", "outreach", "inbox"],
  gcal: ["calendar", "meeting", "schedule", "gcal"],
  discord: ["discord", "channel"],
  "zitemaker-crm": ["zitemaker", "crm", "lead", "outreach"],
  zitemaker: ["zitemaker"],
  mcp: ["mcp"],
};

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

/** One hairline-divided line of connector sync telemetry: a quiet term, then its value. */
function DetailRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-start gap-x-4 border-t border-line py-3 text-label">
      <dt className="pt-px text-ink-3">{term}</dt>
      <dd className="min-w-0 text-ink-2">{children}</dd>
    </div>
  );
}

type SaveValues = (values: Readonly<Record<string, string>>) => Promise<unknown>;

function fieldAside(field: PublicConnectorField): string {
  if (field.source === "env") return "From server env";
  if (field.hasValue) return field.secret ? `Saved ${field.preview}` : "Saved";
  return field.requiredForLive ? "Required" : "Optional";
}

function copyText(value: string, label: string) {
  if (typeof navigator === "undefined" || !navigator.clipboard) {
    toast(`Couldn’t copy ${label}. Select it instead.`);
    return;
  }
  navigator.clipboard
    .writeText(value)
    .then(() => {
      toast(`${label} copied`);
    })
    .catch(() => {
      toast(`Couldn’t copy ${label}. Select it instead.`);
    });
}

/** One manual credential field: saved or cleared independently, secrets masked on return. */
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

function LogoTile({ id, size = 22 }: { id: string; size?: number }) {
  const Icon = sourceLook(id).icon;
  return (
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-row bg-sunken">
      <Icon size={size} />
    </span>
  );
}

function ConnectorRow({
  id,
  name,
  subtitle,
  account,
  live,
  onPress,
}: {
  id: string;
  name: string;
  subtitle: string;
  account: string | null;
  live: boolean;
  onPress: () => void;
}) {
  return (
    <div className="overflow-clip rounded-sm transition-[background-color] duration-hover ease-out has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
      <Tile variant="row" onClick={onPress}>
        <span className="flex min-w-0 items-center gap-3.5">
          <LogoTile id={id} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body-sm text-ink">{name}</span>
            <span className="block truncate text-caption text-ink-3">{live && account ? `Connected · ${account}` : subtitle}</span>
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

function skillMatchesConnector(skill: ConnectorSkillSummary, connectorId: string, recommendedIds: ReadonlySet<string>): boolean {
  if (skill.catalogId && recommendedIds.has(skill.catalogId)) return true;
  const terms = CONNECTOR_SKILL_TERMS[connectorId];
  if (!terms) return false;
  const haystack = `${skill.title} ${skill.summary}`.toLowerCase();
  return terms.some((term) => haystack.includes(term));
}

type DeviceFlow = Extract<ConnectorOAuthStartResult, { readonly kind: "device" }>;
type PkceFlow = Extract<ConnectorOAuthStartResult, { readonly kind: "pkce" }>;

function SetupPanel({
  id,
  name,
  live,
  config,
  save,
  applyConfig,
  disconnect,
  onDone,
}: {
  id: string;
  name: string;
  live: boolean;
  config: PublicConnectorConfig | null;
  save: SaveValues;
  applyConfig?: (next: readonly PublicConnectorConfig[]) => void;
  disconnect?: (connectorId: string) => Promise<readonly PublicConnectorConfig[]>;
  onDone?: () => void;
}) {
  const oauth = config?.oauth;
  const flow = oauth?.flow ?? "manual";
  const clientIdInput = useId();
  const clientSecretInput = useId();
  const manualCodeInput = useId();

  const [typedClientId, setTypedClientId] = useState<string | null>(null);
  const [typedClientSecret, setTypedClientSecret] = useState("");
  const [starting, setStarting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [deviceFlow, setDeviceFlow] = useState<DeviceFlow | null>(null);
  const [pkceFlow, setPkceFlow] = useState<PkceFlow | null>(null);
  const [discordInviteUrl, setDiscordInviteUrl] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState("");
  const [completingManual, setCompletingManual] = useState(false);
  const [showManual, setShowManual] = useState(flow === "manual" || flow === "discord_bot");

  const effectiveClientId = typedClientId ?? oauth?.clientId ?? "";
  const origin = typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:4180";
  const callbackUrl = oauth?.callbackPath ? `${origin}${oauth.callbackPath}` : `${origin}/api/v1/connectors/oauth/callback`;

  useEffect(() => {
    if (!deviceFlow) return;
    let active = true;
    let timer = 0;

    const tick = async () => {
      try {
        const res = await pollConnectorOAuth(id, deviceFlow.flowId);
        if (!active) return;
        if (res.status === "connected") {
          if (res.connectors) applyConfig?.(res.connectors);
          setDeviceFlow(null);
          toast(res.account ? `Connected ${name} (${res.account})` : `Connected ${name}`);
          onDone?.();
          return;
        }
        if (res.status === "error") {
          setDeviceFlow(null);
          toast(res.error);
          return;
        }
        const delayMs = Math.max(2, res.interval ?? deviceFlow.interval) * 1000;
        timer = window.setTimeout(() => void tick(), delayMs);
      } catch {
        if (!active) return;
        timer = window.setTimeout(() => void tick(), Math.max(3, deviceFlow.interval) * 1000);
      }
    };

    timer = window.setTimeout(() => void tick(), Math.max(2, deviceFlow.interval) * 1000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [deviceFlow, id, name, applyConfig, onDone]);

  useEffect(() => {
    if (!pkceFlow) return;
    let active = true;

    const check = async () => {
      try {
        const res = await pollConnectorOAuth(id, pkceFlow.flowId);
        if (!active) return;
        if (res.status === "connected") {
          if (res.connectors) applyConfig?.(res.connectors);
          setPkceFlow(null);
          setManualCode("");
          toast(res.account ? `Connected ${name} (${res.account})` : `Connected ${name}`);
          onDone?.();
        } else if (res.status === "error") {
          setPkceFlow(null);
          toast(res.error);
        }
      } catch {
        // Keep polling gently until the callback resolves or expires.
      }
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { readonly type?: unknown; readonly connectorId?: unknown } | null;
      if (data?.type === "liberty-oauth-done" && data.connectorId === id) {
        void check();
      }
    };

    window.addEventListener("message", onMessage);
    const interval = window.setInterval(() => void check(), 2000);
    return () => {
      active = false;
      window.removeEventListener("message", onMessage);
      window.clearInterval(interval);
    };
  }, [pkceFlow, id, name, applyConfig, onDone]);

  const startOAuth = async () => {
    setStarting(true);
    try {
      const result = await startConnectorOAuth(id, {
        ...(effectiveClientId.trim() ? { clientId: effectiveClientId.trim() } : {}),
        ...(typedClientSecret.trim() ? { clientSecret: typedClientSecret.trim() } : {}),
        origin,
      });
      if (result.kind === "device") {
        setDeviceFlow(result);
        setPkceFlow(null);
      } else if (result.kind === "pkce") {
        setPkceFlow(result);
        setDeviceFlow(null);
        if (typeof window !== "undefined") {
          window.open(result.authorizeUrl, "liberty-oauth", "popup,width=520,height=680");
        }
      } else {
        setDiscordInviteUrl(result.inviteUrl);
        if (typeof window !== "undefined") {
          window.open(result.inviteUrl, "_blank", "noopener,noreferrer");
        }
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not start sign-in.");
    } finally {
      setStarting(false);
    }
  };

  const finishManualPkce = async () => {
    if (!pkceFlow || !manualCode.trim()) return;
    setCompletingManual(true);
    try {
      const done = await completeConnectorOAuth(id, pkceFlow.flowId, manualCode.trim());
      applyConfig?.(done.connectors);
      setPkceFlow(null);
      setManualCode("");
      toast(done.account ? `Connected ${name} (${done.account})` : `Connected ${name}`);
      onDone?.();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not finish Google sign-in.");
    } finally {
      setCompletingManual(false);
    }
  };

  const handleDisconnect = async () => {
    if (!disconnect) return;
    setDisconnecting(true);
    try {
      await disconnect(id);
      setDeviceFlow(null);
      setPkceFlow(null);
      toast(`${name} disconnected`);
    } catch (error) {
      toast(error instanceof Error ? error.message : `Couldn’t disconnect ${name}.`);
    } finally {
      setDisconnecting(false);
    }
  };

  const fields = config?.fields ?? [];

  return (
    <Card variant="inset" padding="none" clip asChild>
      <section aria-label={`${name} setup`}>
        {flow === "github_device" ? (
          <div className="flex flex-col gap-3 p-5 max-sheet:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-subhead text-ink">GitHub Sign-In</h3>
                <p className="text-caption text-ink-3">Authorize via GitHub Device Flow without copying personal tokens.</p>
              </div>
              {oauth?.account ? <span className="rounded-tag bg-sunken px-2 py-0.5 text-caption text-ink-2">Signed in as {oauth.account}</span> : null}
            </div>
            {deviceFlow ? (
              <div className="flex flex-col gap-3 rounded-control bg-raised p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-caption text-ink-3">Enter this verification code on GitHub</p>
                    <p className="mt-1 text-title tracking-wider text-ink tabular-nums select-all">{deviceFlow.userCode}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" icon={<CopyIcon />} onClick={() => copyText(deviceFlow.userCode, "GitHub code")}>
                      Copy code
                    </Button>
                    <Button variant="primary" size="sm" icon={<ExternalIcon />} asChild>
                      <a href={deviceFlow.verificationUri} target="_blank" rel="noreferrer">
                        Open GitHub
                      </a>
                    </Button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-caption text-ink-3">
                  <span>Waiting for GitHub approval…</span>
                  <Button variant="ghost" size="xs" onClick={() => setDeviceFlow(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <label htmlFor={clientIdInput} className="text-caption text-ink-3">
                    GitHub OAuth App Client ID
                  </label>
                  <Field
                    id={clientIdInput}
                    label="GitHub OAuth App Client ID"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Iv1.… or Ov23li…"
                    value={effectiveClientId}
                    onChange={(event) => setTypedClientId(event.target.value)}
                  />
                </div>
                <Button variant="primary" size="sm" loading={starting} onClick={() => void startOAuth()}>
                  {live ? "Reconnect GitHub" : "Sign in with GitHub"}
                </Button>
              </div>
            )}
          </div>
        ) : null}

        {flow === "google_pkce" ? (
          <div className="flex flex-col gap-3 p-5 max-sheet:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-subhead text-ink">Google Account</h3>
                <p className="text-caption text-ink-3">
                  {oauth?.hasRefreshToken
                    ? "Connected with offline access. Tokens refresh automatically before expiring."
                    : "Sign in with Google OAuth 2.0 (PKCE) so access refreshes automatically."}
                </p>
              </div>
              {oauth?.account ? <span className="rounded-tag bg-sunken px-2 py-0.5 text-caption text-ink-2">{oauth.account}</span> : null}
            </div>

            {pkceFlow ? (
              <div className="flex flex-col gap-3 rounded-control bg-raised p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-body-sm text-ink">Finish signing in inside the Google window…</span>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" icon={<ExternalIcon />} asChild>
                      <a href={pkceFlow.authorizeUrl} target="_blank" rel="noreferrer">
                        Open Google
                      </a>
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setPkceFlow(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
                <div className="flex flex-wrap items-end gap-2 border-t border-line pt-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <label htmlFor={manualCodeInput} className="text-caption text-ink-3">
                      Or paste callback URL / code manually
                    </label>
                    <Field
                      id={manualCodeInput}
                      label="Paste callback URL or code"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="https://…/callback?code=4/0A… or code"
                      value={manualCode}
                      onChange={(event) => setManualCode(event.target.value)}
                    />
                  </div>
                  <Button variant="primary" size="sm" loading={completingManual} disabled={manualCode.trim() === ""} onClick={() => void finishManualPkce()}>
                    Finish
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3 max-sheet:grid-cols-1">
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={clientIdInput} className="text-caption text-ink-3">
                      Google OAuth Client ID
                    </label>
                    <Field
                      id={clientIdInput}
                      label="Google OAuth Client ID"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="123456-….apps.googleusercontent.com"
                      value={effectiveClientId}
                      onChange={(event) => setTypedClientId(event.target.value)}
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={clientSecretInput} className="text-caption text-ink-3">
                      Client secret (if required)
                    </label>
                    <Field
                      id={clientSecretInput}
                      label="Google Client Secret"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={oauth?.hasClientSecret ? "Saved (leave blank to keep)" : "Optional"}
                      value={typedClientSecret}
                      onChange={(event) => setTypedClientSecret(event.target.value)}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-caption text-ink-3">
                    <span className="truncate">Redirect URI: {callbackUrl}</span>
                    <IconButton label="Copy Google redirect URI" icon={<CopyIcon />} onClick={() => copyText(callbackUrl, "Redirect URI")} />
                  </span>
                  <Button variant="primary" size="sm" loading={starting} onClick={() => void startOAuth()}>
                    {live ? "Reconnect Google" : "Continue with Google"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {flow === "discord_bot" ? (
          <div className="flex flex-col gap-3 p-5 max-sheet:p-4">
            <div>
              <h3 className="text-subhead text-ink">Discord Bot Invite</h3>
              <p className="text-caption text-ink-3">Generate a minimal-permission server invite link from your Discord Application ID.</p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <label htmlFor={clientIdInput} className="text-caption text-ink-3">
                  Discord Application Client ID
                </label>
                <Field
                  id={clientIdInput}
                  label="Discord Application Client ID"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="123456789012345678"
                  value={effectiveClientId}
                  onChange={(event) => setTypedClientId(event.target.value)}
                />
              </div>
              <Button variant="secondary" size="sm" loading={starting} onClick={() => void startOAuth()}>
                Get bot invite link
              </Button>
              {discordInviteUrl ? (
                <Button variant="ghost" size="sm" icon={<ExternalIcon />} asChild>
                  <a href={discordInviteUrl} target="_blank" rel="noreferrer">
                    Open invite
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {flow === "github_device" || flow === "google_pkce" ? (
          <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-2.5 max-sheet:px-4">
            <Button variant="text" size="xs" onClick={() => setShowManual((v) => !v)}>
              {showManual ? "Hide manual credentials & allowlists" : "Manual token & allowlists"}
            </Button>
            {live && disconnect ? (
              <Button variant="ghost" size="xs" loading={disconnecting} onClick={() => void handleDisconnect()}>
                Disconnect
              </Button>
            ) : null}
          </div>
        ) : live && disconnect ? (
          <div className="flex items-center justify-end border-t border-line px-5 py-2.5 max-sheet:px-4">
            <Button variant="ghost" size="xs" loading={disconnecting} onClick={() => void handleDisconnect()}>
              Disconnect
            </Button>
          </div>
        ) : null}

        {showManual ? (
          config ? (
            fields.map((field) => (
              <div key={field.key} className="border-t border-line px-5 py-3.5 max-sheet:px-4">
                <CredentialField field={field} save={save} />
              </div>
            ))
          ) : (
            <p className="border-t border-line px-5 py-3.5 text-caption text-ink-3 max-sheet:px-4">Server offline. Credentials can’t be edited right now.</p>
          )
        ) : null}
      </section>
    </Card>
  );
}

export interface ConnectorDetailProps {
  readonly id: string;
  readonly status: ConnectorStatus | null;
  readonly config: PublicConnectorConfig | null;
  readonly save: SaveValues;
  readonly applyConfig?: (next: readonly PublicConnectorConfig[]) => void;
  readonly disconnect?: (id: string) => Promise<readonly PublicConnectorConfig[]>;
  readonly signals: readonly Signal[];
  readonly spaces: readonly Item<"space">[];
  readonly skills?: readonly ConnectorSkillSummary[];
  readonly now: number;
  readonly onClose: () => void;
  readonly onSync?: () => Promise<void>;
  readonly initialConfiguring?: boolean;
  readonly initialTab?: "overview" | "skills";
}

/**
 * Full connector view: header with mark & Connect/Manage action, interactive example prompts card,
 * inline OAuth/Device setup drawer, Overview (description, expandable Commands, status) | Skills tabs, and footer.
 */
export function ConnectorDetail({
  id,
  status,
  config,
  save,
  applyConfig,
  disconnect,
  signals,
  spaces,
  skills = [],
  now,
  onClose,
  onSync,
  initialConfiguring = false,
  initialTab = "overview",
}: ConnectorDetailProps) {
  const shell = useOptionalShell();
  const look = sourceLook(id);
  const name = CONNECTOR_NAME[id] ?? look.name;
  const profile = connectorProfile(id, config);
  const direct = DIRECT_CONNECTORS.has(id);
  const live = (config?.mode ?? status?.mode) === "live";
  const account = config?.oauth?.account ?? null;
  const BrandIcon = look.icon;

  const [tab, setTab] = useState<"overview" | "skills">(initialTab);
  const [configuring, setConfiguring] = useState(initialConfiguring);
  const [commandsOpen, setCommandsOpen] = useState(true);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<ConnectorTestResult | null>(null);

  const mine = signals.filter((signal) => sourceLook(signal.source).name === look.name);
  const routed = [...new Set(mine.map((signal) => signal.spaceId))];
  const routes = routed.map((spaceId) => (spaceId ? spaces.find((space) => space.id === spaceId) : null));
  const path = webhookPath(id);

  const recommendedIds = new Set(profile.recommendedSkills.map((s) => s.id));
  const matchingSkills = skills.filter((skill) => skillMatchesConnector(skill, id, recommendedIds));
  const installedCatalogIds = new Set(matchingSkills.map((s) => s.catalogId).filter((c): c is string => Boolean(c)));
  const remainingRecommended = profile.recommendedSkills.filter((r) => !installedCatalogIds.has(r.id));

  const launchPrompt = (prompt: string) => {
    if (!shell) return;
    if (shell.startChatWithDraft) {
      void shell.startChatWithDraft(textDraft(prompt));
    } else {
      shell.ask(prompt);
    }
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
    if (!onSync) return;
    setSyncing(true);
    void onSync().finally(() => {
      setSyncing(false);
    });
  };

  return (
    <article aria-label={`${name} connector`} className="flex flex-col gap-6">
      <div>
        <Button variant="ghost" size="sm" icon={<ArrowLeftIcon />} onClick={onClose}>
          Connectors
        </Button>
      </div>

      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center">
              <BrandIcon size={34} />
            </span>
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <h2 className="truncate text-title text-ink">{name}</h2>
              {live ? <Dot variant="positive" label={direct ? "Configured" : "Live"} /> : null}
              {live && account ? <span className="truncate text-caption text-ink-3">{account}</span> : null}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {live && config ? (
              <Button variant="secondary" size="sm" loading={testing} onClick={test}>
                Test
              </Button>
            ) : null}
            {live && !direct && onSync ? (
              <Button variant="secondary" size="sm" icon={<RefreshIcon />} loading={syncing} onClick={sync}>
                Sync now
              </Button>
            ) : null}
            <Button
              variant={live ? "secondary" : "primary"}
              size="sm"
              onClick={() => setConfiguring((open) => !open)}
            >
              {configuring ? "Done" : live ? "Manage" : "Connect"}
            </Button>
          </div>
        </div>

        <p className="text-body-sm text-ink-3">{profile.subtitle}</p>

        {result ? (
          <p role="status" aria-live="polite" className="flex items-center gap-2 pt-1 text-caption">
            <Dot variant={result.ok ? "positive" : "attention"} label={result.ok ? "Passed" : "Failed"} />
            <span className={cn("shrink-0 tabular-nums", result.ok ? "text-positive-text" : "text-attention-text")}>
              {result.latencyMs > 0 ? `${result.latencyMs.toLocaleString()} ms` : result.ok ? "OK" : "Failed"}
            </span>
            <span className="min-w-0 truncate text-ink-2" title={result.message}>
              {result.message}
            </span>
          </p>
        ) : null}
      </header>

      {configuring ? (
        <SetupPanel
          id={id}
          name={name}
          live={live}
          config={config}
          save={save}
          {...(applyConfig ? { applyConfig } : {})}
          {...(disconnect ? { disconnect } : {})}
          onDone={() => setConfiguring(false)}
        />
      ) : null}

      <Card variant="raised" padding="none" clip>
        <div className="divide-y divide-line">
          {profile.prompts.map((prompt) => (
            <Tile key={prompt} variant="row" onClick={() => launchPrompt(prompt)}>
              <span className="flex items-center gap-3">
                <span aria-hidden="true" className="inline-flex shrink-0">
                  <BrandIcon size={16} />
                </span>
                <span className="min-w-0 flex-1 text-body-sm text-ink">{prompt}</span>
              </span>
            </Tile>
          ))}
        </div>
      </Card>

      <div className="flex flex-col gap-5">
        <div className="flex items-center">
          <Segmented
            label={`${name} sections`}
            value={tab}
            options={[
              { value: "overview", label: "Overview" },
              { value: "skills", label: "Skills" },
            ]}
            onValueChange={(value) => {
              if (value === "overview" || value === "skills") setTab(value);
            }}
          />
        </div>

        {tab === "overview" ? (
          <div className="flex flex-col gap-6">
            <p className="text-body-sm text-ink-2">{profile.overview}</p>

            <div className="flex flex-col gap-3">
              <div className="flex items-center">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={commandsOpen}
                  onClick={() => setCommandsOpen((open) => !open)}
                >
                  <span className="inline-flex items-center gap-2">
                    <span className="text-section text-ink">Commands</span>
                    <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-sunken px-1.5 text-badge text-ink-3 tabular-nums">
                      {profile.commands.length}
                    </span>
                    {commandsOpen ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
                  </span>
                </Button>
              </div>

              {commandsOpen ? (
                <ul className="flex flex-col divide-y divide-line">
                  {profile.commands.map((cmd) => (
                    <li key={cmd.slug} className="grid grid-cols-[9.5rem_minmax(0,1fr)] items-baseline gap-4 py-2.5 max-sheet:grid-cols-1 max-sheet:gap-1">
                      <span className="truncate text-label text-ink tabular-nums">{cmd.slug}</span>
                      <span className="text-body-sm text-ink-3">{cmd.description}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            {direct ? null : (
              <dl className="flex flex-col">
                <DetailRow term="Last sync">
                  <span className="tabular-nums">{status ? syncWords(status.lastSyncAt, now) : "Offline"}</span>
                </DetailRow>
                <DetailRow term="Cards">
                  <span className="tabular-nums">
                    {mine.length === 0 ? "No cards" : URGENCIES.map((urgency) => `${String(mine.filter((signal) => signal.urgency === urgency).length)} ${URGENCY[urgency].label}`).join(" · ")}
                  </span>
                </DetailRow>
                <DetailRow term="Cursor">
                  <span className="block truncate tabular-nums" title={status?.cursor ?? undefined}>
                    {status?.cursor ?? "None"}
                  </span>
                </DetailRow>
                <DetailRow term="Webhook">
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="min-w-0 truncate rounded-tag bg-sunken px-2 py-0.5 text-caption text-ink tabular-nums">POST {path}</span>
                    <IconButton label={`Copy the ${name} webhook URL`} icon={<CopyIcon />} onClick={() => copyText(`${window.location.origin}${path}`, "Webhook URL")} />
                  </span>
                </DetailRow>
                <DetailRow term="Routes into">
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
                </DetailRow>
              </dl>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {matchingSkills.length === 0 && remainingRecommended.length === 0 ? (
              <p className="text-body-sm text-ink-3">No connector-specific skills configured yet. Any skill you add in Skills works alongside {name}.</p>
            ) : null}

            {matchingSkills.length > 0 ? (
              <div className="divide-y divide-line">
                {matchingSkills.map((skill) => (
                  <div key={skill.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-body-sm text-ink">{skill.title}</span>
                        <span className="rounded-tag bg-sunken px-1.5 py-0.5 text-badge text-ink-3">{skill.enabled ? "Enabled" : "Disabled"}</span>
                      </div>
                      {skill.summary ? <p className="mt-0.5 text-caption text-ink-3">{skill.summary}</p> : null}
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => shell?.openPanel("skills")}>
                      Open in Skills
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}

            {remainingRecommended.length > 0 ? (
              <div className="divide-y divide-line">
                {remainingRecommended.map((rec) => (
                  <div key={rec.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-body-sm text-ink">{rec.title}</span>
                        <span className="rounded-tag bg-sunken px-1.5 py-0.5 text-badge text-ink-3">Ready-made</span>
                      </div>
                      <p className="mt-0.5 text-caption text-ink-3">{rec.summary}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" size="sm" onClick={() => launchPrompt(rec.prompt)}>
                        Try in chat
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => shell?.openPanel("skills")}>
                        Skills
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-line pt-4">
        <dl className="flex items-baseline gap-6">
          <div>
            <dt className="text-caption text-ink-3">Version</dt>
            <dd className="text-label text-ink tabular-nums">{profile.version}</dd>
          </div>
          {config?.oauth ? (
            <div>
              <dt className="text-caption text-ink-3">Auth</dt>
              <dd className="text-label text-ink">
                {config.oauth.flow === "github_device"
                  ? "GitHub Device Flow"
                  : config.oauth.flow === "google_pkce"
                    ? config.oauth.hasRefreshToken
                      ? "Google OAuth + refresh"
                      : "Google OAuth PKCE"
                    : config.oauth.flow === "discord_bot"
                      ? "Bot token & invite"
                      : "API credentials"}
              </dd>
            </div>
          ) : null}
        </dl>
        <p className="text-caption text-ink-3">Credentials stay on your server. Secrets show masked.</p>
      </footer>
    </article>
  );
}

/** Connectors: a directory of integrations that opens into each connector's detail, interactive prompts, and OAuth setup. */
export function ConnectorsTab({ signals }: { signals: readonly Signal[] }) {
  const store = useLiberty();
  const status = useSystemStatus();
  const { configs, save, apply, disconnect } = useConnectorConfigs();
  const spaces = useItems("space");
  const now = useNow(30_000);
  const [skills, setSkills] = useState<readonly ConnectorSkillSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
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
    let active = true;
    void fetchConnectorSkills().then((loaded) => {
      if (active) setSkills(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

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

  if (opened) {
    return (
      <div className="arrive" onKeyDown={escape}>
        <ConnectorDetail
          key={opened}
          id={opened}
          status={statusOf(opened)}
          config={configOf(opened)}
          save={save}
          applyConfig={apply}
          disconnect={disconnect}
          signals={signals}
          spaces={spaces}
          skills={skills}
          now={now}
          onClose={() => setOpenId(null)}
          onSync={() => syncConnectors(store)}
        />
      </div>
    );
  }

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
          {ids.map((id) => {
            const name = CONNECTOR_NAME[id] ?? sourceLook(id).name;
            const cfg = configOf(id);
            const profile = connectorProfile(id, cfg);
            return (
              <ConnectorRow
                key={id}
                id={id}
                name={name}
                subtitle={profile.subtitle}
                account={cfg?.oauth?.account ?? null}
                live={isLive(id)}
                onPress={() => setOpenId(id)}
              />
            );
          })}
        </div>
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
