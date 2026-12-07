import { ChipButton } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function ChipButtonPage() {
  const [chosen, setChosen] = useState("nothing yet");
  return (
    <>
      <Section
        title="States"
        note="A quick reply: a quiet hairline pill, 32px tall, with ink type. It takes a pale veil on hover, shrinks to 0.97 on press and fades when disabled."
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
        <Props rows={[{ name: "...button props", type: "ComponentProps<\"button\">", description: "A button. The type is button unless you say otherwise. It takes layout classes only." }]} />
      </Section>
    </>
  );
}
