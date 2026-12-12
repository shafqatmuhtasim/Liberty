import type { LibertyStore } from "@liberty/client";
import { toast } from "@liberty/ds";
import { useSyncExternalStore } from "react";

export interface ConnectorStatus {
  readonly id: string;
  readonly mode: "live" | "starter";
  readonly cursor: string | null;
  readonly lastSyncAt: string | null;
}

export interface AgentPresence {
  readonly agent: string;
  readonly state: "working" | "waiting" | "idle" | "done";
  readonly summary: string;
  readonly updatedAt: string;
}

/** The server's autonomous schedule runner: how many windows it watches, what it last armed and what opens next. */
export interface LockdownScheduler {
  readonly enabledCount: number;
  readonly autoArmedCount: number;
  readonly lastCheckAt: string | null;
  readonly lastArmedAt: string | null;
  readonly lastArmedSchedule: string | null;
  readonly nextWindow: {
    readonly scheduleId: string;
    readonly name: string;
    readonly presetId: string;
    readonly startsAt: string;
    readonly openNow: boolean;
  } | null;
}

export interface SystemStatus {
  readonly ok: boolean;
  readonly at: string;
  readonly liber: {
    readonly backends: readonly string[];
    readonly quarantined: readonly string[];
  };
  readonly lockdown: {
    readonly mode: "simulate" | "relay";
    readonly guardConnected: boolean;
    readonly guardDevice: string | null;
    readonly lastReplicaAt: string | null;
    /** The Windows guard is running elevated with --enforce: apps and sites are blocked by the OS, not only timed. */
    readonly enforcing?: boolean;
    readonly scheduler?: LockdownScheduler;
  };
  readonly connectors: readonly ConnectorStatus[];
  readonly agents: readonly AgentPresence[];
}

const ENDPOINT = "/api/v1/system";
const QUIET_POLL_MS = 10_000;

type Json = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): readonly string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === "string") : []);
const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);
const AGENT_STATES: ReadonlySet<string> = new Set(["working", "waiting", "idle", "done"]);

function connectorOf(raw: unknown): ConnectorStatus | null {
  if (!isObject(raw) || typeof raw["id"] !== "string") return null;
  return { id: raw["id"], mode: raw["mode"] === "live" ? "live" : "starter", cursor: textOrNull(raw["cursor"]), lastSyncAt: textOrNull(raw["lastSyncAt"]) };
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

function schedulerOf(raw: unknown): LockdownScheduler | null {
  if (!isObject(raw)) return null;
  const next = raw["nextWindow"];
  return {
    enabledCount: count(raw["enabledCount"]),
    autoArmedCount: count(raw["autoArmedCount"]),
    lastCheckAt: textOrNull(raw["lastCheckAt"]),
    lastArmedAt: textOrNull(raw["lastArmedAt"]),
    lastArmedSchedule: textOrNull(raw["lastArmedSchedule"]),
    nextWindow:
      isObject(next) && typeof next["scheduleId"] === "string" && typeof next["startsAt"] === "string"
        ? {
            scheduleId: next["scheduleId"],
            name: typeof next["name"] === "string" ? next["name"] : "",
            presetId: typeof next["presetId"] === "string" ? next["presetId"] : "",
            startsAt: next["startsAt"],
            openNow: next["openNow"] === true,
          }
        : null,
  };
}

function agentOf(raw: unknown): AgentPresence | null {
  if (!isObject(raw) || typeof raw["agent"] !== "string" || typeof raw["state"] !== "string" || !AGENT_STATES.has(raw["state"])) return null;
  return {
    agent: raw["agent"],
    state: raw["state"] as AgentPresence["state"],
    summary: typeof raw["summary"] === "string" ? raw["summary"] : "",
    updatedAt: typeof raw["updatedAt"] === "string" ? raw["updatedAt"] : "",
  };
}

/** The server's answer, read field by field: anything it leaves out reads as nothing rather than breaking the rail. */
function parseStatus(raw: unknown): SystemStatus | null {
  if (!isObject(raw)) return null;
  const liber = isObject(raw["liber"]) ? raw["liber"] : {};
  const lockdown = isObject(raw["lockdown"]) ? raw["lockdown"] : {};
  const scheduler = schedulerOf(lockdown["scheduler"]);
  return {
    ok: raw["ok"] === true,
    at: typeof raw["at"] === "string" ? raw["at"] : "",
    liber: { backends: strings(liber["backends"]), quarantined: strings(liber["quarantined"]) },
    lockdown: {
      mode: lockdown["mode"] === "relay" ? "relay" : "simulate",
      guardConnected: lockdown["guardConnected"] === true,
      guardDevice: textOrNull(lockdown["guardDevice"]),
      lastReplicaAt: textOrNull(lockdown["lastReplicaAt"]),
      enforcing: lockdown["enforcing"] === true,
      ...(scheduler ? { scheduler } : {}),
    },
    connectors: (Array.isArray(raw["connectors"]) ? raw["connectors"] : []).map(connectorOf).filter((each): each is ConnectorStatus => each !== null),
    agents: (Array.isArray(raw["agents"]) ? raw["agents"] : []).map(agentOf).filter((each): each is AgentPresence => each !== null),
  };
}

// One poller for the whole app, however many places read it. It runs only while something is listening.
let current: SystemStatus | null = null;
let currentKey = "null";
let timer: ReturnType<typeof setInterval> | undefined;
let inflight: AbortController | null = null;
const listeners = new Set<() => void>();

function publish(next: SystemStatus | null) {
  const key = JSON.stringify(next);
  if (key === currentKey) return;
  current = next;
  currentKey = key;
  for (const listener of listeners) listener();
}

/** Asks the server again now. Never throws: an unreachable server reads as null. */
export async function refreshSystemStatus(): Promise<void> {
  inflight?.abort();
  const controller = new AbortController();
  inflight = controller;
  try {
    const res = await fetch(ENDPOINT, { headers: { accept: "application/json" }, cache: "no-store", signal: controller.signal });
    publish(res.ok ? parseStatus(await res.json()) : null);
  } catch {
    if (!controller.signal.aborted) publish(null);
  } finally {
    if (inflight === controller) inflight = null;
  }
}

const visible = () => document.visibilityState === "visible";

function onWake() {
  if (visible()) void refreshSystemStatus();
}

function start() {
  void refreshSystemStatus();
  timer = setInterval(onWake, QUIET_POLL_MS);
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
}

function stop() {
  clearInterval(timer);
  timer = undefined;
  inflight?.abort();
  window.removeEventListener("focus", onWake);
  document.removeEventListener("visibilitychange", onWake);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}

const snapshot = () => current;
const serverSnapshot = () => null;

/** The server's view of Liber's brain, the desktop guard, the connectors and any coding agents. Null until it answers. */
export function useSystemStatus(): SystemStatus | null {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}

/** Coding agents that are working right now. */
export function workingAgents(status: SystemStatus | null): readonly AgentPresence[] {
  return status?.agents.filter((agent) => agent.state === "working") ?? [];
}

const AGENT_NAME: Readonly<Record<string, string>> = {
  "claude-code": "Claude Code",
  claude_code: "Claude Code",
  claude: "Claude Code",
  codex: "Codex",
  cursor: "Cursor",
  gemini: "Gemini",
  agy: "Antigravity",
  antigravity: "Antigravity",
};

/** "claude-code" reads as "Claude Code"; an agent this build doesn't know keeps its own name. */
export function agentName(agent: string): string {
  return AGENT_NAME[agent.toLowerCase()] ?? agent;
}

export const CONNECTOR_NAME: Readonly<Record<string, string>> = {
  github: "GitHub",
  "zitemaker-crm": "Zitemaker Dashboard",
  mcp: "MCP server",
  zitemaker: "Zitemaker events",
  discord: "Discord",
  gmail: "Gmail",
  gcal: "Google Calendar",
};

/** Pulls every connector now, says what came in, and reads the server's status again. */
export async function syncConnectors(store: LibertyStore): Promise<void> {
  try {
    const { synced, summarized } = await store.syncMirror();
    const base = synced === 1 ? "Synced 1 connector" : `Synced ${String(synced)} connectors`;
    toast(summarized > 0 ? `${base} · ${String(summarized)} new` : `${base} · up to date`);
  } catch {
    toast("Couldn’t reach the connectors. Try again.");
  } finally {
    void refreshSystemStatus();
  }
}
