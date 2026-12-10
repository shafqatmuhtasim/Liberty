import { IconButton, Tooltip } from "@liberty/ds";
import { MicrophoneIcon, ScissorsIcon, SidebarSimpleIcon, StopIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function IconButtonPage() {
  const [on, setOn] = useState(false);
  return (
    <>
      <Section
        title="States"
        note="34px square, with a 40px hit area that never changes the layout. A toggle sets aria-pressed and holds a pale wash."
        code={`<IconButton label="Make it smaller" icon={<ScissorsIcon />} />
<IconButton label="Hide Liber" icon={<SidebarSimpleIcon weight="fill" />} pressed />
<IconButton label="Make it smaller" icon={<ScissorsIcon />} disabled />`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Rest">
              <IconButton label="Make it smaller" icon={<ScissorsIcon />} />
            </Specimen>
            <Specimen label="Hover">
              <IconButton label="Make it smaller" icon={<ScissorsIcon />} data-force="hover" />
            </Specimen>
            <Specimen label="Pressed (held)">
              <IconButton label="Make it smaller" icon={<ScissorsIcon />} data-force="pressed" />
            </Specimen>
            <Specimen label="Focus">
              <IconButton label="Make it smaller" icon={<ScissorsIcon />} data-force="focus" />
            </Specimen>
            <Specimen label="On (aria-pressed)">
              <IconButton label="Hide Liber" icon={<SidebarSimpleIcon weight="fill" />} pressed />
            </Specimen>
            <Specimen label="Disabled">
              <IconButton label="Make it smaller" icon={<ScissorsIcon />} disabled />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Toggle"
        note="Fill weight for the on state, regular for off."
        code={`<IconButton
  label={on ? "Stop recording" : "Talk instead"}
  icon={on ? <StopIcon weight="fill" /> : <MicrophoneIcon />}
  pressed={on}
  onClick={() => setOn((value) => !value)}
/>

<Tooltip label="Talk instead" side="bottom">
  <IconButton label="Talk instead" icon={<MicrophoneIcon />} />
</Tooltip>`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label={on ? "Listening" : "Idle"}>
              <IconButton
                label={on ? "Stop recording" : "Talk instead"}
                icon={on ? <StopIcon weight="fill" /> : <MicrophoneIcon />}
                pressed={on}
                onClick={() => setOn((value) => !value)}
              />
            </Specimen>
            <Specimen label="With a tooltip">
              <Tooltip label="Talk instead" side="bottom">
                <IconButton label="Talk instead" icon={<MicrophoneIcon />} />
              </Tooltip>
            </Specimen>
            <Specimen label="Square">
              <IconButton label="Talk instead" icon={<MicrophoneIcon />} shape="square" />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "The accessible name. There is no visible text." },
            { name: "icon", type: "ReactNode (required)", description: "A Phosphor icon, drawn at 18px in regular weight." },
            { name: "pressed", type: "boolean", description: "A toggle that is on. Sets aria-pressed." },
            { name: "shape", type: '"round" | "square"', description: "square takes 6px corners to sit inside a squared container such as the composer. Defaults to round." },
          ]}
        />
      </Section>
    </>
  );
}
