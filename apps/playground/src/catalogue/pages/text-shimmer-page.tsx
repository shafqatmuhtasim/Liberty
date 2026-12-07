import { Segmented, TextShimmer } from "@liberty/ds";
import type { TextShimmerSpeed } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

type Run = "on" | "off";

export function TextShimmerPage() {
  const [run, setRun] = useState<Run>("on");
  const [speed, setSpeed] = useState<TextShimmerSpeed>("calm");
  return (
    <>
      <Section
        title="States"
        note="Words with a quiet light crossing them, ink-3 to ink and back. It says something is happening without a spinner. Still, or with reduced motion, they are plain words in the colour around them."
        code={`<TextShimmer>Thinking</TextShimmer>
<TextShimmer speed="steady">Checking VaultShop tests</TextShimmer>
<TextShimmer active={false}>Checked VaultShop tests</TextShimmer>`}
      >
        <Stage tone="raised">
          <SpecimenRow>
            <Specimen label="Calm">
              <span className="text-body-sm">
                <TextShimmer>Thinking</TextShimmer>
              </span>
            </Specimen>
            <Specimen label="Steady">
              <span className="text-body-sm">
                <TextShimmer speed="steady">Checking VaultShop tests</TextShimmer>
              </span>
            </Specimen>
            <Specimen label="Still">
              <span className="text-body-sm text-ink-2">
                <TextShimmer active={false}>Checked VaultShop tests</TextShimmer>
              </span>
            </Specimen>
          </SpecimenRow>
        </Stage>
        <Stage tone="lockdown">
          <SpecimenRow>
            <Specimen label="Lockdown, calm" dark>
              <span className="text-body-sm">
                <TextShimmer>Thinking</TextShimmer>
              </span>
            </Specimen>
            <Specimen label="Lockdown, still" dark>
              <span className="text-body-sm text-ink-2">
                <TextShimmer active={false}>Checked VaultShop tests</TextShimmer>
              </span>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Turn it off and the words stay exactly where they were."
        code={`<TextShimmer active={working} speed={speed}>
  Checking VaultShop tests
</TextShimmer>`}
      >
        <Stage tone="raised">
          <div className="flex flex-wrap items-center gap-8">
            <p role="status" className="text-body-lg text-ink-2">
              <TextShimmer active={run === "on"} speed={speed}>Checking VaultShop tests</TextShimmer>
            </p>
            <Segmented
              label="Shimmer"
              value={run}
              onValueChange={(next) => {
                setRun(next as Run);
              }}
              options={[
                { value: "on", label: "Working" },
                { value: "off", label: "Still" },
              ]}
            />
            <Segmented
              label="Speed"
              value={speed}
              onValueChange={(next) => {
                setSpeed(next as TextShimmerSpeed);
              }}
              options={[
                { value: "calm", label: "Calm" },
                { value: "steady", label: "Steady" },
              ]}
            />
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "children", type: "ReactNode (required)", description: "A short line of words. Never a paragraph." },
            { name: "active", type: "boolean", description: "While true the light crosses. Default true." },
            { name: "speed", type: '"calm" | "steady"', description: "2.6s or 1.7s for one crossing. Default calm." },
            { name: "className", type: "string", description: "Layout only. Size and colour come from the text around it." },
          ]}
        />
      </Section>
    </>
  );
}
