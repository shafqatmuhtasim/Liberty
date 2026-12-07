import { Check } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage, StateTable } from "../parts";

const STATES = ["Off", "On"] as const;

function pair(props: Record<string, unknown>, label: string) {
  return [
    <Check key="off" label={`${label}, off`} {...props} />,
    <Check key="on" label={`${label}, on`} defaultChecked {...props} />,
  ];
}

export function CheckPage() {
  const [done, setDone] = useState(false);
  return (
    <>
      <Section
        title="States"
        note="22px and round: a shallow recessed cup with a 1.5px ring that passes 3:1. Ticking fills it with charcoal, the same material as the primary pill, and a pale tick materialises from a quarter of its size and out of focus on a spring that never overshoots, in 240ms. It leaves quicker. Done is muted by the row around it, never struck through."
        code={`<Check label="Mark done: Call the dentist" />
<Check label="Mark done: Call the dentist" defaultChecked />
<Check label="Mark done: Call the dentist" disabled />`}
      >
        <Stage>
          <StateTable
            caption="Check in every state, off and on"
            states={STATES}
            rows={[
              { name: "Rest", cells: pair({}, "Rest") },
              { name: "Hover", cells: pair({ "data-force": "hover" }, "Hover") },
              { name: "Pressed", cells: pair({ "data-force": "pressed" }, "Pressed") },
              { name: "Focus", cells: pair({ "data-force": "focus" }, "Focus") },
              { name: "Disabled", cells: pair({ disabled: true }, "Disabled") },
            ]}
          />
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Click, or focus it and press Space. Toggle it a few times to see the tick come and go."
        code={`const [done, setDone] = useState(false);

<label>
  <Check label="Call the dentist" checked={done} onCheckedChange={(next) => setDone(next === true)} />
  Call the dentist
</label>`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label={done ? "Done" : "Not done"}>
              <label className="flex items-center gap-3 text-body">
                <Check label="Call the dentist" checked={done} onCheckedChange={(next) => setDone(next === true)} />
                <span className={done ? "text-ink-3" : ""}>Call the dentist</span>
              </label>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "The accessible name, such as Mark done: Call the dentist." },
            { name: "checked / defaultChecked", type: "boolean", description: "Controlled or uncontrolled." },
            { name: "onCheckedChange", type: "(checked) => void", description: "Fires on click and on Space." },
            { name: "disabled", type: "boolean", description: "Fades and ignores input." },
          ]}
        />
      </Section>
    </>
  );
}
