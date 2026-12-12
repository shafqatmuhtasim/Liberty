import { Button, Thought } from "@liberty/ds";
import type { ThoughtStep } from "@liberty/ds";
import { useEffect, useState } from "react";
import { Cell, Props, Section, Stage } from "../parts";

const STEPS: readonly Omit<ThoughtStep, "status">[] = [
  { id: "sleep", label: "Checked sleep log (5h 50m)", source: "Sleep log" },
  { id: "ci", label: "Reading the VaultShop test failure", source: "GitHub · vaultshop" },
  { id: "plan", label: "Keeping today to three things", detail: "The scary one goes first." },
];

/** The steps as they stand when `at` of them are finished. */
function stepsAt(at: number): readonly ThoughtStep[] {
  return STEPS.map((step, index) => ({ ...step, status: index < at ? "done" : index === at ? "active" : "pending" }));
}

const BEAT_MS = 900;

function Live() {
  const [run, setRun] = useState({ id: 0, at: STEPS.length });
  const working = run.at < STEPS.length;

  useEffect(() => {
    if (run.at >= STEPS.length) return;
    const timer = window.setTimeout(() => {
      setRun((now) => ({ ...now, at: now.at + 1 }));
    }, BEAT_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [run]);

  return (
    <div className="flex min-h-52 flex-col items-start gap-4">
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          setRun((now) => ({ id: now.id + 1, at: 0 }));
        }}
      >
        Replay
      </Button>
      {working ? (
        <Thought key={run.id} status="working" steps={stepsAt(run.at)} reveal="while-working" className="w-full" />
      ) : (
        <Thought key={run.id} seconds={3} steps={stepsAt(run.at)} reveal="while-working" className="w-full" />
      )}
    </div>
  );
}

function Working() {
  return (
    <div className="grid gap-8 sm:grid-cols-2">
      <Cell label="Collapsed: Thinking… shimmers">
        <Thought status="working" steps={stepsAt(1)} />
      </Cell>
      <Cell label="Open: the light moves to the step under way">
        <Thought status="working" steps={stepsAt(1)} reveal="open" className="w-full" />
      </Cell>
    </div>
  );
}

export function ThoughtPage() {
  return (
    <>
      <Section
        title="Working"
        note="While Liber works it is one quiet line with the bare Liber mark and a shimmering word. Press it at any time for the steps: done ones are ticked, the one under way has the terracotta dot, the rest wait."
        code={`<Thought status="working" steps={steps} />
<Thought status="working" steps={steps} reveal="open" />`}
      >
        <Stage tone="raised">
          <Working />
        </Stage>
        <Stage tone="lockdown">
          <Working />
        </Stage>
      </Section>

      <Section
        title="Completed"
        note="The shimmer stops and the line says how long it took and in how many steps. It still opens. With no steps there is nothing to open, so it is a plain line."
        code={`<Thought seconds={4} steps={steps} />
<Thought seconds={4} steps={steps} reveal="open" />
<Thought seconds={2} />`}
      >
        <Stage tone="raised">
          <div className="grid gap-8 sm:grid-cols-2">
            <Cell label="Collapsed">
              <Thought seconds={4} steps={stepsAt(STEPS.length)} />
            </Cell>
            <Cell label="Open">
              <Thought seconds={4} steps={stepsAt(STEPS.length)} reveal="open" className="w-full" />
            </Cell>
            <Cell label="No steps">
              <Thought seconds={2} />
            </Cell>
          </div>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Replay a run. The steps open while it works and fold away when it is done, unless you have pressed the line yourself: then your choice holds. Toggle it mid-flight and it turns back from where it is."
        code={`<Thought status="working" steps={steps} reveal="while-working" />
<Thought seconds={3} steps={steps} reveal="while-working" />`}
      >
        <Stage tone="raised">
          <Live />
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "status", type: '"working" | "done"', description: "Default done." },
            { name: "seconds", type: "number (required when done)", description: "Whole seconds, shown as Worked for 4s." },
            { name: "label", type: "string (working only)", description: "The words while working. Default Thinking." },
            { name: "steps", type: "ThoughtStep[]", description: "Each has id, label, status (done, active or pending), and optionally detail and source." },
            { name: "reveal", type: '"closed" | "open" | "while-working"', description: "When the steps show before you have chosen. Default closed." },
          ]}
        />
      </Section>
    </>
  );
}
