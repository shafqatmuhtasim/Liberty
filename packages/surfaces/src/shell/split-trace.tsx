import { CheckIcon, ClockIcon, ShieldAlertIcon, cn } from "@liberty/ds";
import type { LedgerId } from "@liberty/domain";
import { useSplit } from "./split-context";
import type { RunTraceStep } from "./split-context";

export function durationWords(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  return minutes === 0 ? `${String(whole)}s` : `${String(minutes)}m ${String(whole % 60)}s`;
}

function StepIcon({ status }: { readonly status: RunTraceStep["status"] }) {
  const Icon = status === "error" ? ShieldAlertIcon : status === "running" ? ClockIcon : CheckIcon;
  return (
    <span className={cn("mt-0.5 inline-flex shrink-0", status === "error" ? "text-danger-text" : "text-ink-3")}>
      <Icon size={16} aria-hidden="true" />
      <span className="sr-only">{status === "error" ? "Failed" : status === "running" ? "Running" : "Done"}</span>
    </span>
  );
}

/** What one reply did on the way to its answer, step by step. Kept for this visit only. */
export function SplitTrace({ id, streamKey }: { readonly id: LedgerId; readonly streamKey: string }) {
  const record = useSplit().getRunTrace(streamKey, id);
  if (!record) return <p className="p-5 text-label text-ink-3">The steps of this run are no longer kept.</p>;
  return (
    <div className="flex min-w-0 flex-col gap-5 p-5">
      <header className="flex flex-col gap-1">
        {record.title ? <h2 className="text-title wrap-break-word text-ink">{record.title}</h2> : null}
        <p className="text-label text-ink-3 tabular-nums">{`Worked for ${durationWords(record.seconds)}`}</p>
      </header>
      <ol aria-label="Steps" className="flex flex-col gap-4">
        {record.steps.map((step, i) => (
          <li key={`${String(i)}-${step.label}`} className="flex min-w-0 gap-3">
            <StepIcon status={step.status} />
            <div className="min-w-0 flex-1">
              <p className="text-body-sm wrap-break-word text-ink">{step.label}</p>
              {step.detail ? <p className="text-caption wrap-break-word whitespace-pre-wrap text-ink-3">{step.detail}</p> : null}
              {step.source ? <p className="text-caption wrap-break-word text-ink-3">{step.source}</p> : null}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
