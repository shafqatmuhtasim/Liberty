import { Segmented } from "@liberty/ds";
import { useState } from "react";
import scenery from "../../scenery/natural-falls.webp";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const ENERGY = [
  { value: "low", label: "Low" },
  { value: "steady", label: "Steady" },
  { value: "high", label: "High" },
] as const;

const HOVER = [
  { value: "low", label: "Low" },
  { value: "steady", label: "Steady" },
  { value: "high", label: "High", "data-force": "hover" },
] as const;

const FOCUS = [
  { value: "low", label: "Low" },
  { value: "steady", label: "Steady", "data-force": "focus" },
  { value: "high", label: "High" },
] as const;

const VIEW = [
  { value: "plan", label: "Plan" },
  { value: "day", label: "Day" },
] as const;

export function SegmentedPage() {
  const [energy, setEnergy] = useState("steady");
  return (
    <>
      <Section
        title="Each option"
        note="A pale cobalt track with a white pill thumb that slides under the label. Columns share the width of the widest label. Click, or Tab in and use the arrow keys: the choice follows focus."
        code={`<Segmented
  label="Energy today"
  options={[
    { value: "low", label: "Low" },
    { value: "steady", label: "Steady" },
    { value: "high", label: "High" },
  ]}
  defaultValue="steady"
/>`}
      >
        <Stage>
          <SpecimenRow>
            {ENERGY.map((option) => (
              <Specimen key={option.value} label={`${option.label} selected`}>
                <Segmented label={`Energy, ${option.label} selected`} options={ENERGY} defaultValue={option.value} />
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Hover, focus and live"
        note="Hover and focus are forced on one option each. The last two are live."
        code={`const [energy, setEnergy] = useState("steady");

<Segmented label="Energy today" options={ENERGY} value={energy} onValueChange={setEnergy} />`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Hover on High">
              <Segmented label="Energy, hover" options={HOVER} defaultValue="steady" />
            </Specimen>
            <Specimen label="Focus on Steady">
              <Segmented label="Energy, focus" options={FOCUS} defaultValue="steady" />
            </Specimen>
            <Specimen label={`Controlled: ${energy}`}>
              <Segmented label="Energy today" options={ENERGY} value={energy} onValueChange={setEnergy} />
            </Specimen>
            <Specimen label="Two options">
              <Segmented label="View" options={VIEW} defaultValue="plan" />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Glass"
        note="Over scenery the track turns to translucent white."
        code={`<Segmented label="Energy over scenery" variant="glass" options={ENERGY} defaultValue="steady" />`}
      >
        <Stage tone="bleed">
          <div className="relative overflow-hidden">
            <img src={scenery} alt="" className="absolute inset-0 size-full object-cover" />
            <div className="relative flex p-8">
              <Segmented label="Energy over scenery" variant="glass" options={ENERGY} defaultValue="steady" />
            </div>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "Names the group for screen readers." },
            { name: "options", type: "{ value, label, ariaLabel? }[]", description: "ariaLabel is required when label is not text." },
            { name: "value / defaultValue", type: "string", description: "Controlled or uncontrolled. One option is always chosen." },
            { name: "onValueChange", type: "(value: string) => void", description: "Fires on click and on arrow keys." },
            { name: "variant", type: '"sunken" | "glass"', description: "Default sunken." },
          ]}
        />
      </Section>
    </>
  );
}
