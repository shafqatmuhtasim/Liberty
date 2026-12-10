import type { Instant, LockdownStatus, NonEmpty, TighteningEdit } from '@liberty/domain';

export interface AgentPresence {
  readonly agent: string;
  readonly state: 'working' | 'waiting' | 'idle' | 'done';
  readonly summary: string;
  readonly activity: string;
  readonly updatedAt: string;
}

export interface ConnectorStatus {
  readonly id: string;
  readonly mode: 'live' | 'starter';
  readonly cursor: string | null;
  readonly lastSyncAt: string | null;
}

export interface SystemStatus {
  readonly ok: boolean;
  readonly at: string;
  readonly liber: {
    readonly backends: readonly string[];
    readonly quarantined: readonly string[];
  };
  readonly lockdown: {
    readonly mode: 'simulate' | 'relay';
    readonly guardConnected: boolean;
    readonly guardDevice: string | null;
    readonly lastReplicaAt: string | null;
    readonly enforcing?: boolean;
    readonly scheduler?: {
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
    };
  };
  readonly connectors: readonly ConnectorStatus[];
  readonly agents: readonly AgentPresence[];
}

export type DownstreamFrame =
  | { readonly type: 'remote_tighten'; readonly edits: NonEmpty<TighteningEdit> }
  | { readonly type: 'replace_roast_kit'; readonly kit: Readonly<Record<string, unknown>> }
  | { readonly type: 'show_nudge'; readonly text: string; readonly route: string }
  | { readonly type: 'destroy_session'; readonly session: string };

interface DownstreamListener {
  readonly device: string;
  readonly send: (frame: DownstreamFrame) => void;
}

const AGENT_STALE_MS = 10 * 60_000;

/**
 * Coordinates live Windows desktop companions (`liberty-shell`) connected over SSE downstream
 * and HTTP upstream. Holds in-memory agent presence and guard connectivity state.
 */
export class DesktopHub {
  readonly #listeners = new Set<DownstreamListener>();
  readonly #agents = new Map<string, AgentPresence>();
  #lastReplicaAt: string | null = null;
  #lastGuardDevice: string | null = null;

  subscribe(device: string, send: (frame: DownstreamFrame) => void): () => void {
    const entry: DownstreamListener = { device, send };
    this.#listeners.add(entry);
    this.#lastGuardDevice = device;
    return () => {
      this.#listeners.delete(entry);
    };
  }

  get guardConnected(): boolean {
    return this.#listeners.size > 0;
  }

  get guardDevice(): string | null {
    for (const l of this.#listeners) return l.device;
    return this.#lastGuardDevice;
  }

  get lastReplicaAt(): string | null {
    return this.#lastReplicaAt;
  }

  push(frame: DownstreamFrame): number {
    let delivered = 0;
    for (const listener of this.#listeners) {
      try {
        listener.send(frame);
        delivered++;
      } catch {
        // Closed streams unregister via abort handler.
      }
    }
    return delivered;
  }

  recordReplica(device: string, at: Instant): void {
    this.#lastGuardDevice = device;
    this.#lastReplicaAt = at;
  }

  recordAgent(input: {
    readonly agent: string;
    readonly state: 'working' | 'waiting' | 'idle' | 'done';
    readonly summary: string;
    readonly activity?: string;
    readonly at: Instant;
  }): void {
    const key = input.agent.trim().toLowerCase() || 'agent';
    this.#agents.set(key, {
      agent: input.agent.trim() || 'agent',
      state: input.state,
      summary: input.summary,
      activity: input.activity ?? '',
      updatedAt: input.at,
    });
  }

  agents(nowMs: number = Date.now()): readonly AgentPresence[] {
    const out: AgentPresence[] = [];
    for (const [key, entry] of this.#agents) {
      const age = nowMs - Date.parse(entry.updatedAt);
      if (Number.isFinite(age) && age > AGENT_STALE_MS && entry.state === 'done') {
        this.#agents.delete(key);
        continue;
      }
      out.push(entry);
    }
    return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}

export function isLockdownStatus(raw: unknown): raw is LockdownStatus {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj['lock'] !== 'object' || obj['lock'] === null || Array.isArray(obj['lock'])) return false;
  const lock = obj['lock'] as Record<string, unknown>;
  return lock['state'] === 'open' || lock['state'] === 'locked';
}
