import { Presence, Thought } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function ThoughtPage() {
  return (
    <>
      <Section
        title="States"
        note="A quiet pill that says how long Liber thought, with Liber's avatar. Muted ink on the pale tint."
        code={`<Thought seconds={4} avatar={<Presence size="sm" />} />`}
      >
        <Stage tone="raised">
          <SpecimenRow>
            <Specimen label="4 seconds">
              <Thought seconds={4} avatar={<Presence size="sm" />} />
            </Specimen>
            <Specimen label="12 seconds">
              <Thought seconds={12} avatar={<Presence size="sm" />} />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "seconds", type: "number (required)", description: "Whole seconds, shown as Thought for 4s." },
            { name: "avatar", type: "ReactNode (required)", description: "Liber's avatar: a Presence in the sm size, on the left." },
          ]}
        />
      </Section>
    </>
  );
}
