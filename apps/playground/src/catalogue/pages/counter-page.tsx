import { Button, Counter } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

function clock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function CounterPage() {
  const [seconds, setSeconds] = useState(1499);
  return (
    <>
      <Section
        title="Sizes"
        note="Inter, like every other word and figure, with tabular figures, so a tick never moves its neighbours. Set light and large for the Lockdown clock."
        code={`<Counter value="24:58" />
<Counter value="09:41" size="xl" />`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="md, 13px">
              <Counter value="24:58" />
            </Specimen>
            <Specimen label="xl, the Lockdown clock">
              <Counter value="09:41" size="xl" />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Ticking"
        note="A character that changes drops in 2px and fades up. The rest stay put. Each press adds a second, so this page stays still for the screenshots."
        code={`const [seconds, setSeconds] = useState(1499);

<Counter value={clock(seconds)} />`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Live">
              <Counter value={clock(seconds)} />
            </Specimen>
            <Specimen label="Add a second">
              <Button size="sm" onClick={() => setSeconds((value) => value + 1)}>
                Tick
              </Button>
            </Specimen>
            <Specimen label="Roll over a minute">
              <Button size="sm" onClick={() => setSeconds((value) => (Math.floor(value / 60) + 1) * 60 - 1)}>
                Near the minute
              </Button>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "value", type: "string", description: 'What is shown, such as "12:04". Changed characters tick in.' },
            { name: "size", type: '"md" | "lg" | "xl"', description: "13px, 20px (both at weight 500) or 136px at weight 200 for the Lockdown clock. Default md." },
            { name: "tone", type: '"default" | "quiet"', description: "quiet is a shade softer: the seconds of a clock whose hours and minutes are what you wait for. Default default." },
            { name: "label", type: "string", description: "Spoken name. Without it the value is read. It is a timer, so it is not announced on every tick." },
          ]}
        />
      </Section>
    </>
  );
}
