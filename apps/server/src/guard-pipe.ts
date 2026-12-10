import { createConnection } from 'node:net';
import type { GauntletAttemptId, GauntletInput, GauntletStage, Instant, LockdownStatus, PresetId } from '@liberty/domain';

const DEFAULT_PIPE = '\\\\.\\pipe\\liberty-guard';
const MAX_FRAME_BYTES = 64 * 1024;
const PIPE_TIMEOUT_MS = 2_500;

interface GuardWireStage {
  readonly stage: string;
  readonly secondsLeft?: number;
  readonly why?: string;
  readonly minutesLasted?: number;
  readonly phrase?: string;
  readonly accepted?: number;
  readonly roastLines?: readonly string[];
  readonly held?: number;
  readonly needed?: number;
}

interface GuardWireStatus {
  readonly locked?: {
    readonly preset: string;
    readonly startedAt: string;
    readonly until: string;
    readonly why: string;
  } | null;
  readonly gauntlet?: {
    readonly attempt: string;
    readonly track: 'standard' | 'break_glass';
    readonly escalation: number;
    readonly stage: GuardWireStage;
  } | null;
  readonly integrity?: 'ok' | 'recovered';
  readonly enforcers?: readonly { readonly name: string; readonly healthy: boolean }[];
}

interface GuardWireResponse {
  readonly v: number;
  readonly ok: boolean;
  readonly status?: GuardWireStatus;
  readonly error?: string;
}

function mapStage(raw: GuardWireStage): GauntletStage {
  switch (raw.stage) {
    case 'cooldown':
      return {
        stage: 'cooldown',
        secondsLeft: raw.secondsLeft ?? 0,
        why: raw.why ?? 'Focus session',
        minutesLasted: raw.minutesLasted ?? 0,
      };
    case 'confession':
      return {
        stage: 'confession',
        phrase: raw.phrase ?? '',
        accepted: raw.accepted ?? 0,
      };
    case 'roast':
      return {
        stage: 'roast',
        lines: raw.roastLines ?? [],
        secondsLeft: raw.secondsLeft ?? 0,
      };
    case 'shame_hold':
    default:
      return {
        stage: 'shame_hold',
        heldMs: Math.round((raw.held ?? 0) / 1_000_000),
        neededMs: Math.round((raw.needed ?? 10_000_000_000) / 1_000_000),
      };
  }
}

function mapStatus(raw: GuardWireStatus): LockdownStatus {
  return {
    lock: raw.locked
      ? {
          state: 'locked',
          preset: raw.locked.preset as PresetId,
          startedAt: raw.locked.startedAt as Instant,
          until: raw.locked.until as Instant,
          why: raw.locked.why,
        }
      : { state: 'open' },
    gauntlet: raw.gauntlet
      ? {
          attempt: raw.gauntlet.attempt as GauntletAttemptId,
          track: raw.gauntlet.track,
          escalation: raw.gauntlet.escalation,
          stage: mapStage(raw.gauntlet.stage),
        }
      : null,
    integrity: raw.integrity === 'recovered' ? 'recovered' : 'ok',
    enforcers: (raw.enforcers ?? []).map((e) => ({ name: e.name, healthy: e.healthy })),
  };
}

function encodeGuardInput(input: GauntletInput): Readonly<Record<string, unknown>> {
  switch (input.in) {
    case 'poll':
      return { kind: 'poll' };
    case 'next':
      return { kind: 'next' };
    case 'never_mind':
      return { kind: 'never_mind' };
    case 'type':
      return { kind: 'type', append: input.append };
    case 'hold':
      return { kind: 'hold', down: input.down };
  }
}

function callGuardPipe(payload: Readonly<Record<string, unknown>>, pipeName = DEFAULT_PIPE): Promise<GuardWireResponse | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: GuardWireResponse | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(value);
    };

    const socket = createConnection(pipeName);
    const timer = setTimeout(() => done(null), PIPE_TIMEOUT_MS);
    const chunks: Buffer[] = [];
    let total = 0;

    socket.once('error', () => done(null));
    socket.once('close', () => done(null));
    socket.once('connect', () => {
      const body = Buffer.from(JSON.stringify({ v: 1, id: 1, ...payload }), 'utf8');
      if (body.length > MAX_FRAME_BYTES) {
        done(null);
        return;
      }
      const header = Buffer.alloc(4);
      header.writeUInt32BE(body.length, 0);
      socket.write(Buffer.concat([header, body]));
    });
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      total += chunk.length;
      if (total < 4) return;
      const merged = Buffer.concat(chunks, total);
      const len = merged.readUInt32BE(0);
      if (len === 0 || len > MAX_FRAME_BYTES) {
        done(null);
        return;
      }
      if (merged.length < 4 + len) return;
      try {
        const parsed = JSON.parse(merged.subarray(4, 4 + len).toString('utf8')) as GuardWireResponse;
        done(parsed);
      } catch {
        done(null);
      }
    });
  });
}

/**
 * Local Windows named-pipe bridge directly to `liberty-guard.exe` (`\\.\pipe\liberty-guard`).
 * Only invoked by the local PC server (strictly refused in `relay` mode).
 */
export async function guardPipeReplaceRoastKit(lines: readonly string[]): Promise<boolean> {
  const res = await callGuardPipe({ op: 'replace_roast_kit', roastKit: { asOfStateVersion: Date.now(), lines: [...lines] } });
  return Boolean(res?.ok);
}

export async function guardPipeStartReleaseGauntlet(): Promise<LockdownStatus | null> {
  const res = await callGuardPipe({ op: 'gauntlet_start', edits: [{ edit: 'lock.release' }] });
  if (!res?.ok || !res.status) return null;
  return mapStatus(res.status);
}

export async function guardPipeStepGauntlet(attempt: GauntletAttemptId, input: GauntletInput): Promise<LockdownStatus | null> {
  const res = await callGuardPipe({ op: 'gauntlet_step', attempt, input: encodeGuardInput(input) });
  if (!res?.ok || !res.status) return null;
  return mapStatus(res.status);
}
