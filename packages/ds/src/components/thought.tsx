import { CheckIcon, ChevronDownIcon, ChevronRightIcon } from "../icons/glyphs";
import { useId, useState } from "react";
import type { ComponentProps, CSSProperties } from "react";
import { cn } from "../lib/cn";
import { Mark } from "./mark";
import { TextShimmer } from "./text-shimmer";

export type ThoughtStepStatus = "done" | "active" | "pending";

export interface ThoughtStep {
  id: string;
  /** What Liber did, in plain words. */
  label: string;
  /** One more line about it, such as what was found. */
  detail?: string;
  /** Where it looked, such as "Sleep log". */
  source?: string;
  status: ThoughtStepStatus;
}

/** closed: shut until asked. open: shown from the start. while-working: shown while Liber works, shut once done. */
export type ThoughtReveal = "closed" | "open" | "while-working";

const STATUS_WORDS: Readonly<Record<ThoughtStepStatus, string>> = { done: "Done", active: "In progress", pending: "To do" };

/** The three markers share one place; the one that leaves shrinks and fades as the next arrives from there. */
function Marker({ status }: { status: ThoughtStepStatus }) {
  const layer = "col-start-1 row-start-1 transition-[scale,opacity] duration-copy ease-out";
  const gone = "scale-50 opacity-0";
  return (
    <span aria-hidden="true" className="grid h-4.75 place-items-center">
      <span className={cn(layer, "grid size-3.5 place-items-center rounded-full bg-sunken text-ink-2 shadow-hairline", status !== "done" && gone)}>
        <CheckIcon size={8} bold />
      </span>
      <span className={cn(layer, "size-1.75 rounded-full bg-accent shadow-dot-soft", status !== "active" && gone)} />
      <span className={cn(layer, "size-1.75 rounded-full shadow-check", status !== "pending" && gone)} />
    </span>
  );
}

function Step({ step, index, last }: { step: ThoughtStep; index: number; last: boolean }) {
  return (
    <li data-status={step.status} style={{ "--i": index } as CSSProperties} className="step-arrive flex gap-2">
      <span className="flex w-(--size-avatar-xs) shrink-0 flex-col items-center">
        <Marker status={step.status} />
        {last ? null : <span aria-hidden="true" className="mt-0.5 -mb-0.5 w-px flex-1 bg-line-2" />}
      </span>
      <div className={cn("min-w-0 flex-1", last ? "pb-0.5" : "pb-3")}>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-label">
          <span className="sr-only">{STATUS_WORDS[step.status]}: </span>
          <span className={cn("min-w-0 tabular-nums", step.status === "pending" ? "text-ink-3" : "text-ink-2")}>
            <TextShimmer active={step.status === "active"}>{step.label}</TextShimmer>
          </span>
          {step.source ? <span className="rounded-2xs px-1.5 text-micro text-ink-3 shadow-edge">{step.source}</span> : null}
        </p>
        {step.detail ? <p className="mt-0.5 text-caption text-ink-3 tabular-nums">{step.detail}</p> : null}
      </div>
    </li>
  );
}

interface ThoughtCommon extends Omit<ComponentProps<"div">, "children"> {
  /** What Liber did, in order. Without any, the summary is a plain line with nothing to open. */
  steps?: readonly ThoughtStep[];
  /** When the steps show before you have chosen. Once you press the summary, your choice holds. */
  reveal?: ThoughtReveal;
  /** Opens the full Run Trace tab in Split View when pressed after completion. */
  onOpenTrace?: () => void;
  /** Accessible name for the Run Trace trigger button when onOpenTrace is provided. */
  traceLabel?: string;
  /** Override text shown while working (e.g. "Checking 24 websites"). */
  workingLabel?: string;
}

export type ThoughtProps = ThoughtCommon &
  (
    | {
        /** working: Liber is on it. The words shimmer. */
        status: "working";
        /** The words while working. Default Thinking…. */
        label?: string;
        seconds?: never;
      }
    | {
        status?: "done";
        /** How long Liber thought, in whole seconds. */
        seconds: number;
        label?: never;
      }
  );

function formatWorkedDuration(seconds: number): string {
  if (seconds < 60) return `${String(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s === 0 ? `${String(m)}m` : `${String(m)}m ${String(s)}s`;
}

/**
 * What Liber is doing, or did, before it answered. One quiet line of muted words, no box and no rule, led by Liber's
 * bare mark: while working the mark blooms and "Thinking…" shimmers, and once done it says how long it took and in how
 * many steps. Press it, at any time, for the steps on a hairline rail; the rows arrive one after the next on a
 * transition, so a change of mind mid-way retargets instead of restarting. Open, the light moves to the step under way,
 * so only one line shimmers at a time.
 */
export function Thought({
  status = "done",
  seconds,
  label = "Working…",
  workingLabel,
  steps = [],
  reveal = "closed",
  onOpenTrace,
  traceLabel,
  className,
  ...props
}: ThoughtProps) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const panel = useId();
  const working = status === "working";
  const expandable = !onOpenTrace && steps.length > 0;
  const open = expandable && (chosen ?? (reveal === "open" || (reveal === "while-working" && working)));
  const activeText = workingLabel ?? label;

  const line = "flex w-fit max-w-full items-center gap-2.5 text-start text-body-sm text-ink-3";
  const summary = (
    <>
      <span aria-hidden="true" className={cn("block w-4.5 shrink-0 text-accent", working && "animate-orbit-think")}>
        {working ? <Mark brand="liber" motion="bloom" /> : <Mark brand="liber" />}
      </span>
      {working ? (
        <TextShimmer active={!open}>{activeText}</TextShimmer>
      ) : (
        <span className="tabular-nums">
          Worked for {formatWorkedDuration(seconds ?? 0)}
          {expandable ? ` · ${steps.length} ${steps.length === 1 ? "step" : "steps"}` : null}
        </span>
      )}
    </>
  );

  return (
    <div data-status={status} className={cn("arrive flex min-w-0 flex-col items-start", className)} {...props}>
      {!working && onOpenTrace ? (
        <button
          type="button"
          aria-label={traceLabel}
          onClick={onOpenTrace}
          className={cn(line, "relative detent-card hover-fine:text-ink-2 pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:-inset-y-1.75")}
        >
          {summary}
          <ChevronRightIcon size={14} aria-hidden="true" className="-ms-1 text-ink-3" />
        </button>
      ) : expandable ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => {
            setChosen(!open);
          }}
          className={cn(line, "relative detent-card hover-fine:text-ink-2 pointer-coarse:before:absolute pointer-coarse:before:inset-x-0 pointer-coarse:before:-inset-y-1.75")}
        >
          {summary}
          <ChevronDownIcon size={11} bold aria-hidden="true" className={cn("transition-[rotate] duration-tick ease-detent", open && "rotate-180")} />
        </button>
      ) : (
        <div className={line}>{summary}</div>
      )}
      {expandable ? (
        <ol id={panel} aria-label="Steps" data-state={open ? "open" : "closed"} className="steps-panel flex w-full flex-col pt-3">
          {steps.map((step, index) => (
            <Step key={step.id} step={step} index={index} last={index === steps.length - 1} />
          ))}
        </ol>
      ) : null}
    </div>
  );
}
