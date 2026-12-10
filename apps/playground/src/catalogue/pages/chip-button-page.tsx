import { ChipButton } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function ChipButtonPage() {
  const [chosen, setChosen] = useState("nothing yet");
  return (
    <>
      <Section
        title="States"
        note="A quick reply: a soft pill, 32px tall, with ink type. It takes a pale veil on hover, shrinks to 0.97 on press and fades when disabled."
        code={`<ChipButton>Shrink it</ChipButton>
<ChipButton disabled>Not yet</ChipButton>`}
      >
        <Stage tone="sunken">
          <SpecimenRow>
            <Specimen label="Rest">
              <ChipButton>Shrink it</ChipButton>
            </Specimen>
            <Specimen label="Hover">
              <ChipButton data-force="hover">Shrink it</ChipButton>
            </Specimen>
            <Specimen label="Pressed">
              <ChipButton data-force="pressed">Shrink it</ChipButton>
            </Specimen>
            <Specimen label="Focus">
              <ChipButton data-force="focus">Shrink it</ChipButton>
            </Specimen>
            <Specimen label="Disabled">
              <ChipButton disabled>Shrink it</ChipButton>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Line, block and chosen"
        note="line is a bare hairline pill straight on the ground that whitens under the pointer: a follow-up, a starter or a choice Liber offers. block fills the column as a 12px row that wraps. aria-pressed marks the one you chose with an ink ring, never a tick."
        code={`<ChipButton variant="line">Plan my afternoon</ChipButton>
<ChipButton variant="line" block>Plan my afternoon around the two calls</ChipButton>
<ChipButton variant="line" aria-pressed>Ship it today</ChipButton>`}
      >
        <Stage>
          <div className="flex max-w-sm flex-col items-start gap-3">
            <ChipButton variant="line">Plan my afternoon</ChipButton>
            <ChipButton variant="line" data-force="hover">
              Hovered
            </ChipButton>
            <ChipButton variant="line" aria-pressed>
              Ship it today
            </ChipButton>
            <ChipButton variant="line" block>
              Plan my afternoon around the two calls
            </ChipButton>
          </div>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Chips usually sit under one of Liber's lines, as the replies of a Message."
        code={`<ChipButton onClick={() => reply("Shrink it")}>Shrink it</ChipButton>`}
      >
        <Stage tone="sunken">
          <div className="flex flex-wrap items-center gap-3">
            {["Shrink it", "Not yet"].map((label) => (
              <ChipButton
                key={label}
                onClick={() => {
                  setChosen(label);
                }}
              >
                {label}
              </ChipButton>
            ))}
            <span role="status" className="text-label text-ink-3">
              You chose: {chosen}
            </span>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "variant", type: '"soft" | "line"', description: "soft is a quick reply under Liber's line. line is a bare hairline follow-up, starter or choice. Defaults to soft." },
            { name: "block", type: "boolean", description: "Fill the column as a 12px row whose words wrap from the start edge." },
            { name: "...button props", type: 'ComponentProps<"button">', description: "A button. The type is button unless you say otherwise. aria-pressed marks the chosen one. It takes layout classes only." },
          ]}
        />
      </Section>
    </>
  );
}
