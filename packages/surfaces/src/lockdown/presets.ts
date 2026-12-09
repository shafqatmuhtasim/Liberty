import { useLiberty } from "@liberty/client";
import { toast } from "@liberty/ds";
import type { BlockRule, Instant, NonEmpty, PresetId, TighteningEdit } from "@liberty/domain";
import { MAX_REMOTE_LOCK_MS, clampRemoteTighten, instantFromMs } from "@liberty/domain";
import { useState } from "react";
import type { LockdownConfig, LockdownPresetConfig } from "../shell/settings-api";
import { nowInstant } from "../shell/time";

export const CAP_HOURS = MAX_REMOTE_LOCK_MS / 3_600_000;

export interface Preset {
  readonly id: PresetId;
  readonly name: string;
  /** One line on what the preset is for. */
  readonly line: string;
  readonly domains: readonly string[];
  /** Windows apps. Only a full path blocks anything; a bare name is kept as a note. */
  readonly processes: readonly string[];
  /** Sites that stay open inside the preset. */
  readonly allowUrls: readonly string[];
  /** How long it runs when you don't say. */
  readonly minutes: number;
  /** A hard wall, such as sleep. */
  readonly strict: boolean;
}

/**
 * What goes dark when the server's presets can't be read. Each preset is sent as `block.add` edits ahead of the
 * `lock.start`, so the guard holds the same list the card shows, even for a preset it has never seen.
 */
export const PRESETS: readonly Preset[] = [
  {
    id: "focus" as PresetId,
    name: "Deep Code",
    line: "Feeds and video off. The editor, docs and your dev servers stay up.",
    domains: ["x.com", "twitter.com", "youtube.com", "reddit.com", "twitch.tv"],
    processes: [],
    allowUrls: [],
    minutes: 90,
    strict: false,
  },
  {
    id: "writing" as PresetId,
    name: "Writing",
    line: "Every inbox and chat goes quiet too. Just the page.",
    domains: ["x.com", "reddit.com", "youtube.com", "news.ycombinator.com", "discord.com"],
    processes: [],
    allowUrls: [],
    minutes: 60,
    strict: false,
  },
  {
    id: "bedtime" as PresetId,
    name: "Bedtime",
    line: "Nothing bright and endless after dark. Sleep is the work.",
    domains: ["youtube.com", "twitch.tv", "x.com", "reddit.com", "store.steampowered.com"],
    processes: [],
    allowUrls: [],
    minutes: 480,
    strict: true,
  },
];

export const fromConfig = (preset: LockdownPresetConfig): Preset => ({
  id: preset.id as PresetId,
  name: preset.name,
  line: preset.tagline,
  domains: preset.domains,
  processes: preset.processes,
  allowUrls: preset.allowUrls,
  minutes: preset.defaultMinutes,
  strict: preset.strict,
});

/** The server's presets, or the three built in while it loads or can't be reached. */
export function presetsFrom(config: LockdownConfig | null): readonly Preset[] {
  const saved = config?.presets ?? [];
  return saved.length > 0 ? saved.map(fromConfig) : PRESETS;
}

export const presetName = (id: string, presets: readonly Preset[] = PRESETS): string =>
  presets.find((preset) => preset.id === id)?.name ?? PRESETS.find((preset) => preset.id === id)?.name ?? id.replace(/[-_]/g, " ");

export const EXACT_PATH_NOTE = "Apps are matched by exact path, never by name, so your dev javaw.exe is never touched.";

/** A Windows app written as its full path, which is the only way the guard will match it. */
export const isFullPath = (value: string): boolean => /^[a-z]:[\\/]/i.test(value) || value.startsWith("\\\\");

/** Every edit that starts a lock: the lock, then each of its preset's sites and full-path apps, which the guard adds to the running lock. */
export function startEdits(preset: Preset, until: Instant, why: string): NonEmpty<TighteningEdit> {
  const rules: BlockRule[] = [
    ...preset.domains.map((value): BlockRule => ({ kind: "domain", value })),
    ...preset.processes.filter(isFullPath).map((value): BlockRule => ({ kind: "executable", value })),
  ];
  return [{ edit: "lock.start", preset: preset.id, until, why }, ...rules.map((rule): TighteningEdit => ({ edit: "block.add", preset: preset.id, rule }))];
}

export const untilFrom = (fromMs: number, minutes: number): Instant => instantFromMs(fromMs + minutes * 60_000);

/** 90 reads as "1 hour 30 min", 45 as "45 minutes". */
export function durationWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${String(m)} minutes`;
  const hours = h === 1 ? "1 hour" : `${String(h)} hours`;
  return m === 0 ? hours : `${hours} ${String(m)} min`;
}

/** 90 reads as "1h 30m": the short form for figures in a row. */
export function durationShort(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${String(m)}m`;
  return m === 0 ? `${String(h)}h` : `${String(h)}h ${String(m)}m`;
}

/**
 * Sends tightening edits through whichever door this device has: the PC's guard directly, or the remote relay with
 * every lock capped at 24 hours from now. Says what happened, including a cap or a queue.
 */
export type TightenResult = "applied" | "queued" | "failed";

export function useTighten(): { readonly busy: boolean; run(edits: NonEmpty<TighteningEdit>, done: string): Promise<TightenResult> } {
  const store = useLiberty();
  const [busy, setBusy] = useState(false);
  const run = async (edits: NonEmpty<TighteningEdit>, done: string): Promise<TightenResult> => {
    const bridge = store.lockdown;
    const capped = bridge.role === "remote" ? clampRemoteTighten(edits, nowInstant()) : edits;
    const cut = capped.some((each, index) => each !== edits[index]);
    setBusy(true);
    try {
      const result = bridge.role === "remote" ? await bridge.tighten(capped) : (await bridge.apply(edits), "applied" as const);
      const said = result === "applied" ? done : "Queued for your PC. It locks the moment it’s back.";
      toast(cut ? `${said} Capped at ${String(CAP_HOURS)} hours from now.` : said);
      return result === "applied" ? "applied" : "queued";
    } catch {
      toast("That didn’t reach the guard. Nothing changed.");
      return "failed";
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}
