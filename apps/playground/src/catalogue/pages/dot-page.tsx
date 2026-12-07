import { Dot } from "@liberty/ds";
import type { DotVariant } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const VARIANTS: readonly { variant: DotVariant; use: string }[] = [
  { variant: "attention", use: "Needs you" },
  { variant: "accent", use: "Now, or selected" },
  { variant: "positive", use: "Done" },
  { variant: "live", use: "Something is running" },
];

export function DotPage() {
  return (
    <>
      <Section
        title="Variants"
        note="7px. Attention is terracotta, positive is emerald and live pings slowly, so colour is never the only signal: a dot sits beside words or carries a label."
        code={`<Dot variant="attention" />
<Dot variant="accent" />
<Dot variant="positive" />
<Dot variant="live" label="Agent running" />`}
      >
        <Stage>
          <SpecimenRow>
            {VARIANTS.map(({ variant, use }) => (
              <Specimen key={variant} label={variant}>
                <span className="flex items-center gap-2.5 text-body">
                  <Dot variant={variant} />
                  {use}
                </span>
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "variant", type: '"attention" | "accent" | "positive" | "live"', description: "Default accent. live is emerald with a slow ping, paused under reduced motion." },
            { name: "halo", type: "boolean", description: "A soft ring of the accent round it: the mark of a mirror card." },
            { name: "label", type: "string", description: "Makes it an image with this name. Without it the dot is decoration." },
          ]}
        />
      </Section>
    </>
  );
}
