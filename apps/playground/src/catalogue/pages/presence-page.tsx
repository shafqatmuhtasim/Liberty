import { Presence, Segmented } from "@liberty/ds";
import type { PresenceState } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const STATES: readonly { state: PresenceState; line: string }[] = [
  { state: "idle", line: "At rest." },
  { state: "thinking", line: "The mark swells and dims, gently." },
  { state: "listening", line: "A slow breath." },
  { state: "done", line: "One cobalt ring, once." },
];

const LABEL: Readonly<Record<PresenceState, string>> = { idle: "Idle", thinking: "Thinking", listening: "Listening", done: "Done" };

export function PresencePage() {
  const [state, setState] = useState<PresenceState>("idle");
  return (
    <>
      <Section
        title="States"
        note="Liber's avatar is the cobalt Liber mark on a white circle with a soft shadow. Thinking is never a spinner: the mark swells a little and dims, then comes back, over 1.4 seconds. With reduced motion the mark holds still and the avatar wears a pale halo."
        code={`<Presence state="idle" size="xl" />
<Presence state="thinking" size="xl" />
<Presence state="listening" size="xl" />
<Presence state="done" size="xl" />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            {STATES.map(({ state: each, line }) => (
              <Specimen key={each} label={`${each}. ${line}`}>
                <div className="p-3">
                  <Presence state={each} size="xl" />
                </div>
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Sizes"
        note="24px beside a line of text and in a pill, 30px in the panel header, 44px and 72px for a larger welcome."
        code={`<Presence size="sm" />
<Presence size="md" />
<Presence size="lg" />
<Presence size="xl" />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            {(["sm", "md", "lg", "xl"] as const).map((size) => (
              <Specimen key={size} label={size}>
                <Presence size={size} />
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Pick a state. It is a transition, so changing your mind halfway is smooth. The state is decoration: Liber's panel says it in words too."
        code={`const [state, setState] = useState<PresenceState>("idle");

<Presence state={state} size="lg" />`}
      >
        <Stage tone="raised">
          <div className="flex flex-wrap items-center gap-8">
            <div className="p-3" data-testid="live-presence">
              <Presence state={state} size="lg" />
            </div>
            <Segmented
              label="Presence state"
              value={state}
              onValueChange={(next) => {
                setState(next as PresenceState);
              }}
              options={STATES.map(({ state: each }) => ({ value: each, label: LABEL[each] }))}
            />
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "state", type: '"idle" | "thinking" | "listening" | "done"', description: "What Liber is doing. Default idle. It sets data-state on the root." },
            { name: "size", type: '"sm" | "md" | "lg" | "xl"', description: "24, 30, 44 or 72px. The mark is 62% of the circle. Default md." },
          ]}
        />
      </Section>
    </>
  );
}
