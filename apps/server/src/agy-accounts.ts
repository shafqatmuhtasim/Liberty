/**
 * Several Google accounts for agy, one profile folder each (`.liberty-acp`, `.liberty-acp-2`, …), so Liber can
 * keep answering when one account runs out of quota.
 *
 * - `listAgyAccounts` finds the profiles in the home folder and the email each one signed in with.
 * - `fetchAgyUsage` asks agy for an account's quota by running `agy usage --json` against a copy of its token.
 * - `createAgyLoginManager` runs `agy acp --login` headless: it hands back Google's link, then takes the code.
 * - `createSwitchingBackend` answers with the active account and, when it reports it is out of quota, moves on
 *   to the next signed-in account and tries the same turn again.
 */
import { spawn, type ChildProcess, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import type { AgyModelOption, ModelBackend, ModelEvent, ToolHost } from '@liberty/liber';

export const DEFAULT_PROFILE = '.liberty-acp';
/** Profile folders Liberty makes and may delete: `.liberty-acp` and `.liberty-acp-<suffix>`. */
const PROFILE_RE = /^\.liberty-acp(?:-[a-z0-9]{1,24})?$/;
const APP_DATA_DIR = 'antigravity-cli';
const TOKEN_FILE = 'antigravity-oauth-token';

export const isLibertyProfile = (name: string): boolean => PROFILE_RE.test(name);

export interface AgyAccount {
  /** Profile folder under the home folder, such as `.liberty-acp-2`. */
  readonly geminiDir: string;
  /** The Google account it signed in with, when agy stored the token as a file (Linux). */
  readonly email: string | null;
  readonly signedIn: boolean;
}

/** A profile name is a folder in the home folder; an absolute path is used as it is. */
const profilePath = (geminiDir: string, home: string = homedir()) => (isAbsolute(geminiDir) ? geminiDir : join(home, geminiDir));
const tokenPath = (geminiDir: string, home?: string) => join(profilePath(geminiDir, home), APP_DATA_DIR, TOKEN_FILE);

export function readAccountEmail(geminiDir: string, home?: string): string | null {
  try {
    const raw = JSON.parse(readFileSync(tokenPath(geminiDir, home), 'utf8')) as { id_token_email?: unknown };
    return typeof raw.id_token_email === 'string' && raw.id_token_email.includes('@') ? raw.id_token_email : null;
  } catch {
    return null;
  }
}

function accountOf(geminiDir: string, home?: string): AgyAccount {
  const hasToken = existsSync(tokenPath(geminiDir, home));
  // On Windows agy keeps the token in Credential Manager, so the folder existing is the best sign we get.
  const signedIn = hasToken || (process.platform === 'win32' && existsSync(profilePath(geminiDir, home)));
  return { geminiDir, email: hasToken ? readAccountEmail(geminiDir, home) : null, signedIn };
}

/** Every Liberty profile in the home folder that holds a sign-in, plus the active one whatever its state. */
export function listAgyAccounts(active: string, home: string = homedir()): readonly AgyAccount[] {
  let names: string[] = [];
  try {
    names = readdirSync(home).filter(isLibertyProfile);
  } catch {
    names = [];
  }
  const found = names.map((name) => accountOf(name, home)).filter((account) => account.signedIn);
  if (!found.some((account) => account.geminiDir === active)) found.push(accountOf(active, home));
  const rank = (dir: string) => (dir === DEFAULT_PROFILE ? 0 : Number(dir.slice(DEFAULT_PROFILE.length + 1)) || 1_000);
  return found.sort((a, b) => rank(a.geminiDir) - rank(b.geminiDir) || a.geminiDir.localeCompare(b.geminiDir));
}

/** The next free profile name: `.liberty-acp` when unused, then `.liberty-acp-2`, `-3`, … */
export function nextProfileName(home: string = homedir()): string {
  if (!existsSync(join(home, DEFAULT_PROFILE))) return DEFAULT_PROFILE;
  for (let n = 2; n < 100; n++) {
    const name = `${DEFAULT_PROFILE}-${String(n)}`;
    if (!existsSync(join(home, name))) return name;
  }
  throw new Error('too many agy profiles');
}

export interface AgyQuotaBucket {
  readonly id: string;
  /** `5h` or `weekly`. */
  readonly window: string;
  /** 0 to 1. */
  readonly remaining: number;
  readonly resetsAt: string | null;
}

export interface AgyQuotaGroup {
  readonly name: string;
  readonly models: readonly string[];
  readonly buckets: readonly AgyQuotaBucket[];
}

/** Reads the groups out of `agy usage --json`. Anything it can't read comes back as null. */
export function parseAgyUsage(stdout: string): readonly AgyQuotaGroup[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.trim());
  } catch {
    return null;
  }
  const groups = (parsed as { command?: { data?: { groups?: unknown } } })?.command?.data?.groups;
  if (!Array.isArray(groups)) return null;
  return groups.flatMap((group): AgyQuotaGroup[] => {
    if (typeof group !== 'object' || group === null) return [];
    const g = group as { name?: unknown; description?: unknown; buckets?: unknown };
    if (typeof g.name !== 'string') return [];
    const listed = typeof g.description === 'string' ? (/Models within this group:\s*(.+)$/i.exec(g.description)?.[1] ?? '') : '';
    const buckets = Array.isArray(g.buckets)
      ? g.buckets.flatMap((bucket): AgyQuotaBucket[] => {
          const b = bucket as { id?: unknown; window?: unknown; remaining_fraction?: unknown; reset_time?: unknown };
          if (typeof b?.id !== 'string' || typeof b.remaining_fraction !== 'number') return [];
          return [
            {
              id: b.id,
              window: typeof b.window === 'string' ? b.window : '',
              remaining: Math.min(1, Math.max(0, b.remaining_fraction)),
              resetsAt: typeof b.reset_time === 'string' && b.reset_time ? b.reset_time : null,
            },
          ];
        })
      : [];
    return [{ name: g.name, models: listed.split(',').map((m) => m.trim()).filter(Boolean), buckets }];
  });
}

/**
 * Asks agy for an account's quota. `agy usage` only reads the default profile, so it runs with a throwaway home
 * folder holding a copy of this profile's token. Null when the account has no token file or agy can't answer.
 */
export function fetchAgyUsage(agyBin: string, geminiDir: string, timeoutMs = 30_000): Promise<readonly AgyQuotaGroup[] | null> {
  const token = tokenPath(geminiDir);
  if (!existsSync(token)) return Promise.resolve(null);
  const home = mkdtempSync(join(tmpdir(), 'liberty-agy-usage-'));
  const cleanup = () => {
    try {
      rmSync(home, { recursive: true, force: true });
    } catch {
      // Best-effort temp cleanup.
    }
  };
  try {
    mkdirSync(join(home, '.gemini', APP_DATA_DIR), { recursive: true, mode: 0o700 });
    copyFileSync(token, join(home, '.gemini', APP_DATA_DIR, TOKEN_FILE));
  } catch {
    cleanup();
    return Promise.resolve(null);
  }
  return new Promise((resolveUsage) => {
    execFile(
      agyBin,
      ['usage', '--json'],
      { cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home }, timeout: timeoutMs, windowsHide: true, maxBuffer: 1_000_000 },
      (_error, stdout) => {
        cleanup();
        resolveUsage(parseAgyUsage(String(stdout)));
      },
    );
  });
}

/** How much is left for one model, by the tightest of its group's limits; null when the group isn't known. */
export function remainingFor(groups: readonly AgyQuotaGroup[] | null, modelName: string): number | null {
  const group = groups?.find((g) => g.models.some((m) => m.toLowerCase() === modelName.toLowerCase()));
  if (!group || group.buckets.length === 0) return null;
  return Math.min(...group.buckets.map((b) => b.remaining));
}

/** `gemini-4-neon` and `Gemini 4 Neon` are one key, so a usage list may spell a model either way. */
const nameKey = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Every spelling the usage list may use for one model. The string asked for always counts. When agy's own model list
 * identifies exactly one model by it (as an id or a display name), that model's id and display name count too, unless
 * another listed model shares the spelling. Nothing is guessed from partial names.
 */
export function modelSpellings(model: string, models: readonly AgyModelOption[]): ReadonlySet<string> {
  const wanted = nameKey(model);
  const spellings = new Set<string>();
  if (!wanted) return spellings;
  spellings.add(wanted);
  const named = models.filter((option) => nameKey(option.id) === wanted || nameKey(option.name) === wanted);
  const only = named[0];
  if (!only || named.some((option) => option.id !== only.id)) return spellings;
  for (const spelling of [nameKey(only.id), nameKey(only.name)]) {
    const shared = models.some((other) => other.id !== only.id && (nameKey(other.id) === spelling || nameKey(other.name) === spelling));
    if (spelling && !shared) spellings.add(spelling);
  }
  return spellings;
}

export type QuotaReading =
  | { readonly kind: 'known'; readonly remaining: number }
  /** agy has no usage to give for this account (no readable token, or it said nothing). */
  | { readonly kind: 'unavailable' }
  /** agy gave usage, but its list does not name this model, or names it with no limit. */
  | { readonly kind: 'unlisted' }
  /** No reading was made, or it failed. */
  | { readonly kind: 'unread' };

/**
 * How much is left for one model, by the tightest limit of every group that names it. `usage` is `undefined` when no
 * reading exists, `null` or empty when agy has none for the account. Unknown stays unknown: it never counts as plenty.
 */
export function readQuota(usage: readonly AgyQuotaGroup[] | null | undefined, model: string, models: readonly AgyModelOption[] = []): QuotaReading {
  if (usage === undefined) return { kind: 'unread' };
  if (usage === null || usage.length === 0) return { kind: 'unavailable' };
  const spellings = modelSpellings(model, models);
  const matches = usage.filter((group) => group.models.some((entry) => spellings.has(nameKey(entry))));
  if (matches.length === 0 || matches.some((group) => group.buckets.length === 0)) return { kind: 'unlisted' };
  return { kind: 'known', remaining: Math.min(...matches.flatMap((group) => group.buckets.map((bucket) => bucket.remaining))) };
}

export interface BackgroundModel {
  /** The identifier to ask agy for. */
  readonly model: string;
  readonly label: string;
  /** Why the preferred model was not used, when it was not. */
  readonly note: string | null;
}

/**
 * The model unattended work asks for. The owner's background choice is used only when this profile's model list offers
 * it unambiguously; otherwise work stays on the chat model. It never leaves the profile's provider or account.
 */
export function pickBackgroundModel(chat: string, preferred: string, models: readonly AgyModelOption[]): BackgroundModel {
  const find = (name: string): AgyModelOption | null => {
    const key = nameKey(name);
    const matches = (option: AgyModelOption) => nameKey(option.id) === key || nameKey(option.name) === key;
    const first = key ? models.find(matches) : undefined;
    // A spelling that two different listed models share does not identify either of them.
    return first && !models.some((option) => option.id !== first.id && matches(option)) ? first : null;
  };
  const named = (name: string): BackgroundModel => {
    const option = find(name);
    return { model: option?.id ?? name.trim(), label: option?.name ?? name.trim(), note: null };
  };
  const wanted = preferred.trim();
  const fallback = named(chat);
  if (!wanted) return fallback;
  if (models.length === 0) return { ...fallback, note: 'Background model can be checked once agy lists its models; using the chat model.' };
  const option = find(wanted);
  if (!option) return { ...fallback, note: `${wanted} is not offered by this profile; background work uses ${fallback.label}.` };
  return { model: option.id, label: option.name, note: null };
}

export type PauseWhy = 'off' | 'provider' | 'unread' | 'unavailable' | 'unlisted' | 'reserved';

export interface BackgroundReadiness extends BackgroundModel {
  readonly ready: boolean;
  readonly why: PauseWhy | null;
  /** What is happening and what to do about it, in words the owner sees. Empty when ready. */
  readonly message: string;
  readonly remaining: number | null;
}

export interface BackgroundInput {
  /** The owner's Background reasoning switch. */
  readonly enabled: boolean;
  /** Whether Antigravity is the provider answering. Background work never moves to another one. */
  readonly agyFirst: boolean;
  readonly chatModel: string;
  readonly backgroundModel: string;
  readonly reservePercent: number;
  readonly models: readonly AgyModelOption[];
  /** The active profile's usage: `undefined` when none was read, `null` when agy has none for it. */
  readonly usage: readonly AgyQuotaGroup[] | null | undefined;
  readonly platform?: NodeJS.Platform;
}

const pct = (fraction: number): string => `${String(Math.round(fraction * 100))}%`;

function unavailableMessage(platform: NodeJS.Platform): string {
  const why = platform === 'win32' ? "agy keeps this Google sign-in where Liberty can't read its usage" : 'agy gave no usage for this Google account';
  return `No quota reading is available: ${why}, so model work stays paused. Turn off Background reasoning in Settings to finish research without a model.`;
}

/**
 * Whether optional model work may start, and if not, exactly why and what the owner can do. Unknown quota always
 * pauses. A model that agy's usage list names differently from its model list is matched only through that model list.
 */
export function backgroundReadiness(input: BackgroundInput): BackgroundReadiness {
  const plan = pickBackgroundModel(input.chatModel, input.backgroundModel, input.models);
  const paused = (why: PauseWhy, message: string, remaining: number | null = null): BackgroundReadiness => ({ ...plan, ready: false, why, message, remaining });
  if (!input.enabled) return paused('off', 'Background reasoning is off in Settings.');
  if (!input.agyFirst) return paused('provider', 'Background reasoning runs only on Antigravity, and another provider is answering now. Nothing was sent to it.');
  const reading = readQuota(input.usage, plan.model, input.models);
  switch (reading.kind) {
    case 'unread':
      return paused('unread', 'Waiting for a quota reading from agy. It will try again soon.');
    case 'unavailable':
      return paused('unavailable', unavailableMessage(input.platform ?? process.platform));
    case 'unlisted':
      return paused('unlisted', `No quota reading for ${plan.label}: agy's usage list doesn't name it. Pick another background model in Settings or turn off Background reasoning.`);
    case 'known':
      if (reading.remaining <= input.reservePercent / 100) {
        return paused('reserved', `Quota reserved for chat and coding: ${pct(reading.remaining)} of ${plan.label} left, keeping ${String(input.reservePercent)}%.`, reading.remaining);
      }
      return { ...plan, ready: true, why: null, message: '', remaining: reading.remaining };
  }
}

const QUOTA_RE = /exhausted your (?:quota|capacity)|(?:usage|quota) limit reached|out of quota|resource_exhausted|quota exceeded|\b429\b/i;

/** True when an agy error or a short reply says the account ran out of quota. */
export const isQuotaMessage = (text: string): boolean => QUOTA_RE.test(text);

export interface AgyLoginStart {
  readonly id: string;
  readonly geminiDir: string;
  readonly url: string;
}

export interface AgyLoginManager {
  start(): Promise<AgyLoginStart>;
  finish(id: string, code: string): Promise<AgyAccount>;
  cancel(id: string): void;
  /** Stops every sign-in still waiting, at shutdown. */
  closeAll(): void;
}

interface PendingLogin {
  readonly geminiDir: string;
  readonly proc: ChildProcess;
  output: string;
  exited: boolean;
  exitCode: number | null;
  readonly expires: NodeJS.Timeout;
  readonly onChange: Set<() => void>;
}

const LOGIN_URL_RE = /https:\/\/accounts\.google\.com\/\S+/;

/**
 * Runs `agy acp --gemini-dir <new profile> --login` with its input on a pipe: agy prints Google's sign-in link and
 * waits for the code from the page it lands on. A sign-in left waiting for 10 minutes is stopped and its folder
 * removed, and so is one that fails.
 */
export function createAgyLoginManager(options: { readonly agyBin: () => string | null; readonly home?: string; readonly ttlMs?: number }): AgyLoginManager {
  const home = options.home ?? homedir();
  const ttlMs = options.ttlMs ?? 10 * 60_000;
  const pending = new Map<string, PendingLogin>();

  const discard = (id: string, removeProfile: boolean) => {
    const login = pending.get(id);
    if (!login) return;
    pending.delete(id);
    clearTimeout(login.expires);
    const removeFolder = () => {
      if (!removeProfile || existsSync(tokenPath(login.geminiDir, home)) || !isLibertyProfile(login.geminiDir)) return;
      try {
        rmSync(join(home, login.geminiDir), { recursive: true, force: true });
      } catch {
        // Best effort.
      }
    };
    if (login.exited) {
      removeFolder();
      return;
    }
    // agy writes its log as it shuts down, so the folder goes once it has exited.
    login.proc.once('exit', removeFolder);
    login.proc.kill();
  };

  const waitFor = (login: PendingLogin, done: () => boolean, timeoutMs: number) =>
    new Promise<boolean>((resolveWait) => {
      if (done()) {
        resolveWait(true);
        return;
      }
      const check = () => {
        if (!done()) return;
        cleanup();
        resolveWait(true);
      };
      const timer = setTimeout(() => {
        cleanup();
        resolveWait(done());
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        login.onChange.delete(check);
      };
      login.onChange.add(check);
    });

  return {
    async start() {
      const agyBin = options.agyBin();
      if (!agyBin) throw new Error('agy was not found on the server');
      // One sign-in at a time keeps profile names from racing.
      for (const id of pending.keys()) discard(id, true);
      const geminiDir = nextProfileName(home);
      const env: NodeJS.ProcessEnv = { ...process.env };
      for (const key of ['SSH_CONNECTION', 'SSH_CLIENT', 'SSH_TTY', 'GEMINI_HOME']) delete env[key];
      const proc = spawn(agyBin, ['acp', '--gemini-dir', profilePath(geminiDir, home), '--login'], {
        cwd: home,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const id = randomUUID();
      const login: PendingLogin = {
        geminiDir,
        proc,
        output: '',
        exited: false,
        exitCode: null,
        expires: setTimeout(() => discard(id, true), ttlMs),
        onChange: new Set(),
      };
      const changed = () => {
        for (const fn of login.onChange) fn();
      };
      const take = (chunk: Buffer) => {
        login.output = (login.output + chunk.toString('utf8')).slice(-20_000);
        changed();
      };
      proc.stdout?.on('data', take);
      proc.stderr?.on('data', take);
      proc.once('error', (error) => {
        login.output += `\n${error.message}`;
        login.exited = true;
        changed();
      });
      proc.once('exit', (code) => {
        login.exited = true;
        login.exitCode = code;
        changed();
      });
      pending.set(id, login);

      await waitFor(login, () => LOGIN_URL_RE.test(login.output) || login.exited, 30_000);
      const url = LOGIN_URL_RE.exec(login.output)?.[0];
      if (!url) {
        const why = login.output.trim().split('\n').at(-1) ?? '';
        discard(id, true);
        throw new Error(why ? `agy didn't start a sign-in: ${why}` : "agy didn't start a sign-in");
      }
      return { id, geminiDir, url };
    },

    async finish(id, code) {
      const login = pending.get(id);
      if (!login) throw new Error('This sign-in expired. Start again.');
      const trimmed = code.trim();
      if (!trimmed || /[\r\n]/.test(trimmed)) throw new Error('Paste the code from the page Google showed you.');
      const before = login.output.length;
      login.proc.stdin?.write(`${trimmed}\n`);
      await waitFor(login, () => login.exited, 60_000);
      const said = login.output.slice(before);
      const signedIn = login.exited && login.exitCode === 0 && existsSync(tokenPath(login.geminiDir, home));
      if (!signedIn) {
        discard(id, true);
        const why = said.trim().split('\n').filter(Boolean).at(-1) ?? '';
        if (!why || /invalid_grant/i.test(why)) throw new Error("Google didn't accept that code. Start again and paste the newest one.");
        throw new Error(`Sign-in failed: ${why}`);
      }
      discard(id, false);
      return accountOf(login.geminiDir, home);
    },

    cancel(id) {
      discard(id, true);
    },

    closeAll() {
      for (const id of pending.keys()) discard(id, true);
    },
  };
}

/** Text held back at the start of a reply while it could still be agy saying the account is out of quota. */
const HOLD_CHARS = 240;

/**
 * One agy backend over several accounts. It answers with the first account in `order()`; when that account
 * reports it is out of quota before it did anything (no tool call, no reply yet), it moves to the next one and
 * calls `onSwitch` so the next turns start there.
 */
export function createSwitchingBackend(options: {
  readonly order: () => readonly string[];
  readonly backendFor: (geminiDir: string) => ModelBackend;
  readonly onSwitch: (from: string, to: string) => void;
}): ModelBackend {
  return {
    id: 'pc_agy_acp',
    trainingFree: true,

    async available() {
      for (const dir of options.order()) {
        if (await options.backendFor(dir).available().catch(() => false)) return true;
      }
      return false;
    },

    async *run(request, tools, signal): AsyncIterable<ModelEvent> {
      const profiles = options.order();
      // Only the active profile's budget was checked for unattended work.
      const order = request.background ? profiles.slice(0, 1) : profiles;
      let ran: string | null = null;
      // What the last account that ran out said, shown as it is when no other account can answer.
      let spent: { readonly held: readonly ModelEvent[] } | { readonly error: unknown } | null = null;
      for (let i = 0; i < order.length; i++) {
        const dir = order[i]!;
        const inner = options.backendFor(dir);
        if (!(await inner.available().catch(() => false))) continue;
        if (ran !== null) options.onSwitch(ran, dir);
        ran = dir;
        const last = i === order.length - 1;
        let acted = false;
        const watched: ToolHost = {
          call: (name, args, toolCallId) => {
            acted = true;
            return tools.call(name, args, toolCallId);
          },
        };
        let held: ModelEvent[] = [];
        let heldText = '';
        let flowing = false;
        let outOfQuota = false;
        const release = function* () {
          flowing = true;
          yield* held;
          held = [];
        };
        try {
          for await (const ev of inner.run(request, watched, signal)) {
            if (flowing || ev.ev === 'thought') {
              yield ev;
              continue;
            }
            if (ev.ev === 'text') {
              held.push(ev);
              heldText += ev.delta;
              if (heldText.length >= HOLD_CHARS || acted) yield* release();
              continue;
            }
            if (ev.ev === 'end' && !acted && !last && isQuotaMessage(heldText)) {
              outOfQuota = true;
              spent = { held };
              break;
            }
            yield* release();
            yield ev;
            if (ev.ev === 'end' || ev.ev === 'foreign_tool') return;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (flowing || acted || last || signal.aborted || !isQuotaMessage(message)) throw error;
          outOfQuota = true;
          spent = { error };
        }
        if (!outOfQuota) {
          yield* release();
          return;
        }
      }
      if (spent && 'error' in spent) throw spent.error;
      if (spent) {
        yield* spent.held;
        yield { ev: 'end' };
        return;
      }
      if (ran === null) throw new Error('No signed-in agy account is available.');
    },

    async dispose() {
      await Promise.all(options.order().map((dir) => options.backendFor(dir).dispose?.().catch(() => undefined)));
    },
  };
}
