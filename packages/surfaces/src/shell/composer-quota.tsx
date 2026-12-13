import { cn } from "@liberty/ds";
import { agyModelsOf, formatResetIn, quotaGroupForModel, quotaWindowsOf, useAgyUsage, useLibertySettings } from "./settings-api";
import type { AgyQuotaBucket, PublicLibertySettings } from "./settings-api";

const isAgyActive = (settings: PublicLibertySettings | null): settings is PublicLibertySettings =>
  settings !== null &&
  (settings.ai.provider === "agy_acp" || (settings.ai.provider === "auto" && settings.ai.agyAcp.enabled && settings.environment.agyInstalled));

const bucketTone = (remaining: number): string => {
  if (remaining <= 0.05) return "text-danger-text";
  if (remaining <= 0.2) return "text-attention-text";
  return "";
};

function QuotaMetric({ label, bucket }: { label: string; bucket: AgyQuotaBucket }) {
  const pct = Math.round(bucket.remaining * 100);
  const reset = formatResetIn(bucket.resetsAt);
  return (
    <span className={cn("inline-flex items-baseline gap-1", bucketTone(bucket.remaining))}>
      <span>{`${label} ${String(pct)}%`}</span>
      {reset ? <span className="text-ink-3">{`(${reset})`}</span> : null}
    </span>
  );
}

/** Quiet 5-hour + weekly quota readout below the chat composer when Antigravity is active. */
export function ComposerQuota() {
  const { settings } = useLibertySettings();
  const active = isAgyActive(settings);
  const { usage } = useAgyUsage(active && Boolean(settings?.environment.agyAuthReady));

  if (!active) return null;
  const groups = usage[settings.ai.agyAcp.geminiDir];
  const models = agyModelsOf(settings);
  const activeModel = models.find((each) => each.id === settings.ai.agyAcp.model);
  const group = quotaGroupForModel(groups, settings.ai.agyAcp.model, activeModel?.name);
  const { fiveHour, weekly } = quotaWindowsOf(group);
  if (!fiveHour && !weekly) return null;

  return (
    <div aria-label="Model quota" className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1.5 text-caption text-ink-3 tabular-nums">
      {fiveHour ? <QuotaMetric label="5h" bucket={fiveHour} /> : null}
      {fiveHour && weekly ? <span aria-hidden="true">·</span> : null}
      {weekly ? <QuotaMetric label="Weekly" bucket={weekly} /> : null}
    </div>
  );
}
