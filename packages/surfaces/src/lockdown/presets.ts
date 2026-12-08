import { useLiberty } from "@liberty/client";
import { toast } from "@liberty/ds";
import type { BlockRule, Instant, NonEmpty, PresetId, TighteningEdit } from "@liberty/domain";
import { MAX_REMOTE_LOCK_MS, clampRemoteTighten, instantFromMs } from "@liberty/domain";
import { useState } from "react";
import { nowInstant } from "../shell/time";

export const CAP_HOURS = MAX_REMOTE_LOCK_MS / 3_600_000;

export interface Preset {
  readonly id: PresetId;
  readonly name: string;
  /** One line on what the preset is for. */
  readonly line: string;
  readonly domains: readonly string[];
}

/**
 * What goes dark. Each preset is sent as `block.add` edits ahead of the `lock.start`, so the guard holds the same
 * list this card shows, even for a preset it has never seen. Apps are only ever blocked by their exact path, never
 * by a bare name, so a dev build's javaw.exe keeps running under every one of them.
 */
export const PRESETS: readonly Preset[] = [
  {
    id: "deep-code" as PresetId,
    name: "Deep Code",
    line: "Feeds and video off. The editor, docs and your dev servers stay up.",
    domains: ["x.com", "twitter.com", "youtube.com", "reddit.com", "twitch.tv"],
  },
  {
    id: "writing" as PresetId,
    name: "Writing",
    line: "Every inbox and chat goes quiet too. Just the page.",
    domains: ["x.com", "reddit.com", "youtube.com", "news.ycombinator.com", "discord.com"],
  },
  {
    id: "bedtime" as PresetId,
    name: "Bedtime",
    line: "Nothing bright and endless after dark. Sleep is the work.",
    domains: ["youtube.com", "twitch.tv", "x.com", "reddit.com", "store.steampowered.com"],
  },
];

export const presetById = (id: PresetId): Preset | undefined => PRESETS.find((preset) => preset.id === id);

export const presetName = (id: PresetId): string => presetById(id)?.name ?? id.replace(/[-_]/g, " ");

export const EXACT_PATH_NOTE = "Apps are matched by exact path, never by name, so your dev javaw.exe is never touched.";

/** Every edit that starts a lock: the lock, then each of its preset's blocks, which the guard adds to the running lock. */
export function startEdits(preset: Preset, until: Instant, why: string): NonEmpty<TighteningEdit> {
  const blocks = preset.domains.map((value): TighteningEdit => {
    const rule: BlockRule = { kind: "domain", value };
    return { edit: "block.add", preset: preset.id, rule };
  });
  return [{ edit: "lock.start", preset: preset.id, until, why }, ...blocks];
}

export const untilFrom = (fromMs: number, minutes: number): Instant => instantFromMs(fromMs + minutes * 60_000);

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
