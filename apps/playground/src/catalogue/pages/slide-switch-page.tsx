import { SlideSwitch } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function SlideSwitchPage() {
  const [on, setOn] = useState(false);
  return (
    <>
      <Section
        title="States"
        note="Lockdown's breaker: a knurled metal knob in a black slot, mounted on a machined plate, with a lamp that glows ember when it is thrown. It is a real switch: Space, Enter and the arrow keys all work. Only the knob's translate and the lamp's opacity move."
        code={`<SlideSwitch label="Lockdown breaker" defaultChecked={false}>
  <b>Ready to lock in</b>
  <small>Throw the switch</small>
</SlideSwitch>`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            <Specimen label="Off">
              <SlideSwitch label="Lockdown breaker, off">
                <b className="text-body-sm font-semibold">Ready to lock in</b>
                <small className="text-label text-ink-2">Throw the switch</small>
              </SlideSwitch>
            </Specimen>
            <Specimen label="On">
              <SlideSwitch label="Lockdown breaker, on" defaultChecked>
                <b className="text-body-sm font-semibold">Locked in</b>
                <small className="text-label text-ink-2">Minecraft · VaultShop sign fix</small>
              </SlideSwitch>
            </Specimen>
            <Specimen label="Disabled">
              <SlideSwitch label="Lockdown breaker, disabled" disabled />
            </Specimen>
          </SpecimenRow>
        </Stage>
        <Stage tone="lockdown">
          <SpecimenRow>
            <Specimen label="On, in Lockdown" dark>
              <SlideSwitch label="Lockdown breaker, on, dark" defaultChecked>
                <b className="text-body-sm font-semibold">Locked in</b>
                <small className="text-label text-ink-2">Held until 12:30</small>
              </SlideSwitch>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Weight"
        note="Drag the knob and it follows your hand one to one, resisting past either end; on release it goes where your speed carries it, to whichever end is nearer. A click throws it on a 260ms ease-out, so throwing it back halfway retargets from where it is. Under reduced motion it changes at once."
        code={`const [on, setOn] = useState(false);

<SlideSwitch label="Lockdown breaker" checked={on} onCheckedChange={setOn} />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            <Specimen label={on ? "On" : "Off"}>
              <SlideSwitch label="Lockdown breaker, live" checked={on} onCheckedChange={setOn} />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "What the switch does. Spoken with its state; the role is switch." },
            { name: "checked / defaultChecked", type: "boolean", description: "Controlled or uncontrolled." },
            { name: "onCheckedChange", type: "(checked) => void", description: "Fires when the knob is thrown, dragged or moved with the keys." },
            { name: "children", type: "ReactNode", description: "The words mounted beside the slot on the plate, such as a bold line over a quiet one." },
            { name: "disabled", type: "boolean", description: "Fades and ignores input." },
          ]}
        />
      </Section>
    </>
  );
}
