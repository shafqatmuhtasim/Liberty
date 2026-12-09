import type { LockdownStatus } from "@liberty/domain";
import { ArrowClockwiseIcon, ClockCountdownIcon, HeartbeatIcon, ShieldCheckIcon, StackIcon, TargetIcon } from "@phosphor-icons/react";
import type { LockdownConfig, LockdownHistoryEntry } from "../shell/settings-api";
import type { SystemStatus } from "../shell/system";
import { hhmm } from "../shell/time";
import { MetricGrid, MetricTile } from "../shell/workbench";
import { Chip, Lamp, Panel, PanelHead } from "./instrument";
import { durationShort, presetName } from "./presets";
import type { Preset } from "./presets";

type Verdict = "holding" | "completed" | "extended";

const VERDICT: Readonly<Record<Verdict, string>> = {
  holding: "Holding",
  completed: "Ran its time",
  extended: "Extended",
};

/** What the ledger can say about an entry: the server marks a start "active" and never revisits it, so a passed end time is the verdict. */
function verdictOf(entry: LockdownHistoryEntry, now: number): Verdict {
  if (entry.outcome === "extended") return "extended";
  if (entry.outcome === "completed") return "completed";
  return Date.parse(entry.until) > now ? "holding" : "completed";
}

const ENFORCER: Readonly<Record<string, { readonly name: string; readonly line: string }>> = {
  hosts: { name: "Hosts file", line: "Points every blocked site at nowhere, for every browser and app on the PC." },
  "windows-guard": { name: "Windows guard", line: "The service that holds the lock and the gauntlet, and outlives a restart." },
  "dev-simulator": { name: "Dev simulator", line: "The server is standing in for a guard. Nothing on a PC is blocked." },
  "dry-run": { name: "Dry run", line: "The guard is running without touching the system: it records what it would block." },
};

const enforcerOf = (name: string) => ENFORCER[name] ?? { name: name.replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase()), line: "Reported by the guard." };

function dayWords(ms: number, now: number): string {
  const day = (at: number) => {
    const d = new Date(at);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = Math.round((day(now) - day(ms)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Date(ms).toLocaleDateString(undefined, days < 7 ? { weekday: "long" } : { day: "numeric", month: "short" });
}

/** One line of the ledger: when, what held, for how long, why, and how it ended. */
function LedgerRow({ entry, presets, now }: { entry: LockdownHistoryEntry; presets: readonly Preset[]; now: number }) {
  const start = Date.parse(entry.startedAt);
  const end = Date.parse(entry.until);
  const verdict = verdictOf(entry, now);
  return (
    <li className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1.5 border-t border-line px-5 py-3.5 first:border-t-0 @max-room-narrow/horizon:grid-cols-[minmax(0,1fr)_auto]">
      <div className="text-caption text-ink-3 tabular-nums @max-room-narrow/horizon:col-span-2">
        <p className="font-medium text-ink-2">{Number.isNaN(start) ? "Unknown" : dayWords(start, now)}</p>
        <p>{Number.isNaN(start) || Number.isNaN(end) ? "—" : `${hhmm(start)} → ${hhmm(end)}`}</p>
      </div>
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-body-sm font-medium text-ink">
          <span className="truncate">{presetName(entry.preset, presets)}</span>
          <span className="shrink-0 text-label font-regular text-ink-3 tabular-nums">{durationShort(entry.minutes)}</span>
        </p>
        <p className="mt-0.5 truncate text-caption text-ink-3">{entry.why}</p>
      </div>
      <Chip quiet={verdict !== "holding"}>
        <Lamp on={verdict === "holding"} />
        {VERDICT[verdict]}
      </Chip>
    </li>
  );
}

/**
 * History and stats: every session the server has logged, the totals they add up to, and the health of each part of
 * the guard holding the line right now.
 */
export function HistoryTab({
  config,
  presets,
  status,
  system,
  now,
}: {
  config: LockdownConfig | null;
  presets: readonly Preset[];
  status: LockdownStatus | "pc_offline";
  system: SystemStatus | null;
  now: number;
}) {
  const history = (config?.history ?? []).toSorted((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const sessions = history.filter((entry) => entry.outcome !== "extended");
  const extensions = history.length - sessions.length;
  const lockedMinutes = sessions.reduce((sum, entry) => sum + entry.minutes, 0);
  const finished = sessions.filter((entry) => verdictOf(entry, now) === "completed");
  const longest = sessions.reduce((max, entry) => Math.max(max, entry.minutes), 0);
  const offline = status === "pc_offline";
  const guard = offline
    ? { value: "Offline", caption: "Your PC hasn’t answered", tone: "attention" as const }
    : system === null
      ? { value: "Checking", caption: "Asking the server", tone: "plain" as const }
      : system.lockdown.mode === "simulate"
        ? { value: "Simulated", caption: "Dev guard inside the server", tone: "accent" as const }
        : system.lockdown.guardConnected
          ? { value: "Connected", caption: system.lockdown.guardDevice ?? "Guard on your PC", tone: "positive" as const }
          : { value: "Waiting", caption: "Edits queue until the PC is back", tone: "attention" as const };
  const enforcers = offline ? [] : status.enforcers;
  const healthy = enforcers.filter((each) => each.healthy).length;

  return (
    <div className="flex flex-col gap-7">
      <MetricGrid>
        <MetricTile
          label="Sessions logged"
          icon={<StackIcon size={14} />}
          value={String(sessions.length)}
          caption={extensions > 0 ? `${String(extensions)} extended` : "None extended"}
        />
        <MetricTile
          label="Total locked time"
          icon={<ClockCountdownIcon size={14} />}
          value={durationShort(lockedMinutes)}
          caption={longest > 0 ? `Longest ${durationShort(longest)}` : "Nothing locked yet"}
          tone={lockedMinutes > 0 ? "accent" : "plain"}
        />
        <MetricTile
          label="Clean completions"
          icon={<TargetIcon size={14} />}
          value={String(finished.length)}
          unit={sessions.length > 0 ? `of ${String(sessions.length)}` : undefined}
          caption={sessions.length > 0 ? `${String(Math.round((finished.length / sessions.length) * 100))}% ran their full time` : "Start one to begin a record"}
          tone={finished.length > 0 ? "positive" : "plain"}
        />
        <MetricTile label="Guard status" icon={<ShieldCheckIcon size={14} />} value={guard.value} caption={guard.caption} tone={guard.tone} />
      </MetricGrid>

      <div className="grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-7 @max-split/horizon:grid-cols-1">
        <Panel label="Session ledger">
          <PanelHead
            title="Session ledger"
            line={history.length > 0 ? `The last ${String(history.length)} entries, newest first. The server keeps forty.` : "Sessions you start land here."}
          />
          <div className="mt-3.5">
            {history.length > 0 ? (
              <ol aria-label="Sessions" className="flex flex-col border-t border-line">
                {history.map((entry) => (
                  <LedgerRow key={entry.id} entry={entry} presets={presets} now={now} />
                ))}
              </ol>
            ) : (
              <p className="border-t border-line px-5 py-6 text-label text-ink-3">No sessions yet. Arm one from Control and it is logged here.</p>
            )}
          </div>
        </Panel>

        <Panel label="Enforcer health">
          <PanelHead
            title="Enforcer health"
            line={offline ? "Your PC is offline, so the guard can’t report." : enforcers.length === 0 ? "No enforcers reported yet." : `${String(healthy)} of ${String(enforcers.length)} holding.`}
            trailing={<HeartbeatIcon size={16} aria-hidden="true" className="text-ink-3" />}
          />
          <div className="mt-3.5">
            {enforcers.length > 0 ? (
              <ul aria-label="Enforcers" className="flex flex-col border-t border-line">
                {enforcers.map((enforcer) => {
                  const known = enforcerOf(enforcer.name);
                  return (
                    <li key={enforcer.name} className="flex items-start gap-3 border-t border-line px-5 py-3.5 first:border-t-0">
                      <span className="mt-1.5">
                        <Lamp on={enforcer.healthy} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-body-sm font-medium text-ink">
                          {known.name}
                          <span className={enforcer.healthy ? "text-caption font-regular text-ink-3" : "text-caption font-regular text-attention-text"}>
                            {enforcer.healthy ? "Holding" : "Needs a look"}
                          </span>
                        </p>
                        <p className="mt-0.5 text-caption text-ink-3">{known.line}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {!offline && status.integrity === "recovered" ? (
              <p className="flex items-start gap-2 border-t border-line px-5 py-3.5 text-caption text-ink-3">
                <ArrowClockwiseIcon size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
                The guard recovered its state after a restart. Nothing was loosened.
              </p>
            ) : null}
            {system?.lockdown.lastReplicaAt ? (
              <p className="border-t border-line bg-wash px-5 py-3 text-caption text-ink-3 tabular-nums">Last replicated {hhmm(Date.parse(system.lockdown.lastReplicaAt))}</p>
            ) : null}
          </div>
        </Panel>
      </div>
    </div>
  );
}
