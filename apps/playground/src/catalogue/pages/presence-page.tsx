import { Mark, Presence, Segmented } from "@liberty/ds";
import type { PresenceState } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const STATES: readonly { state: PresenceState; line: string }[] = [
  { state: "idle", line: "At rest." },
  { state: "thinking", line: "The petals bloom in turn." },
  { state: "listening", line: "A slow breath." },
  { state: "watching", line: "Looking at the page with you: the petals turn once in forty seconds." },
  { state: "done", line: "One emerald ring, once." },
];

const LABEL: Readonly<Record<PresenceState, string>> = { idle: "Idle", thinking: "Thinking", listening: "Listening", watching: "Watching", done: "Done" };

export function PresencePage() {
  const [state, setState] = useState<PresenceState>("idle");
  return (
    <>
      <Section
        title="States"
        note="Liber's avatar is the three-petal B1 bloom on a quiet squircle tile, with a small terracotta lamp that says Liber is with you. Nothing here is a spinner: thinking blooms the three petals one after another while the mark turns gently, listening takes a slow breath, watching turns it once in forty seconds. With reduced motion the bloom holds still and a pale halo says thinking."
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
        title="Bloom"
        note="While Liber thinks, each petal swells and brightens in turn, a third of a cycle after the one before, as a calm wave round the middle. Every petal is its own layer, so it is only a scale and an opacity. With reduced motion all three rest, whole and still."
        code={`<Presence state="thinking" size="xl" />

<span className="block size-12">
  <Mark brand="liber" motion="bloom" />
</span>`}
      >
        <Stage tone="raised">
          <SpecimenRow>
            <Specimen label="In the avatar, blooming and turning">
              <Presence state="thinking" size="xl" />
            </Specimen>
            <Specimen label="The mark alone, blooming">
              <span className="block size-18 text-ink">
                <Mark brand="liber" motion="bloom" label="Liber, working" />
              </span>
            </Specimen>
            <Specimen label="At rest">
              <span className="block size-18 text-ink">
                <Mark brand="liber" label="Liber, at rest" />
              </span>
            </Specimen>
          </SpecimenRow>
        </Stage>
        <Stage tone="lockdown">
          <SpecimenRow>
            <Specimen label="In Lockdown" dark>
              <Presence state="thinking" size="xl" />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Sizes"
        note="24px beside a line of text and in a pill, 32px in the panel header, 44px and 72px for a larger welcome."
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
            { name: "state", type: '"idle" | "thinking" | "listening" | "watching" | "done"', description: "What Liber is doing. Default idle. It sets data-state on the root." },
            { name: "size", type: '"sm" | "md" | "lg" | "xl"', description: "24, 32, 44 or 72px. The bloom is 58% of the tile. Default md." },
          ]}
        />
      </Section>
    </>
  );
}
