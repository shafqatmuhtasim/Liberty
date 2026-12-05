import { Counter, Dot, IconButton, Pill, Ring } from "@liberty/ds";
import { CalendarBlankIcon, ImageIcon, StopIcon } from "@phosphor-icons/react";
import cabin from "../../scenery/natural-cabin.webp";
import falls from "../../scenery/natural-falls.webp";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

function Backdrop({ src, children }: { src: string; children: React.ReactNode }) {
  return (
    <div className="relative overflow-hidden">
      <img src={src} alt="" className="absolute inset-0 size-full object-cover" />
      <div className="relative flex flex-wrap items-start gap-x-10 gap-y-6 p-8">{children}</div>
    </div>
  );
}

export function PillPage() {
  return (
    <>
      <Section
        title="Glass over scenery"
        note="Translucent white with a soft shadow, an inset highlight along the top edge and a gentle blur of what is behind it."
        code={`<Pill variant="glass">Friday, 4 December</Pill>
<Pill variant="glass" as="button" leading={<ImageIcon size={16} />}>
  Scenery
</Pill>
<Pill variant="glass" leading={<Ring value={62} />}>
  2 agents
  <Counter value="04:12" />
</Pill>`}
      >
        <Stage tone="bleed">
        <Backdrop src={falls}>
          <Pill variant="glass">Friday, 4 December</Pill>
          <Pill variant="glass" as="button" leading={<ImageIcon size={16} />}>
              Scenery
            </Pill>
          <Pill variant="glass" as="button" leading={<ImageIcon size={16} />} data-force="pressed">
              Scenery
            </Pill>
          <Pill variant="glass" as="button" leading={<ImageIcon size={16} />} data-force="focus">
              Scenery
            </Pill>
        </Backdrop>
        <p className="px-6 py-3 text-caption text-ink-3 sm:px-8">Left to right: a static pill, then a button at rest, pressed and focused.</p>
        </Stage>
        <Stage tone="bleed">
        <Backdrop src={cabin}>
          <Pill variant="glass" leading={<Ring value={62} />}>
              2 agents
              <Counter value="04:12" />
            </Pill>
        </Backdrop>
        <p className="px-6 py-3 text-caption text-ink-3 sm:px-8">With a Ring and a Counter, as the agents pill.</p>
        </Stage>
      </Section>

      <Section
        title="Solid and plain"
        note="Solid is a white raised pill. Plain has no surface and gains a wash when it is a button."
        code={`<Pill variant="solid" leading={<CalendarBlankIcon size={16} />}>Friday</Pill>
<Pill
  variant="solid"
  leading={<Dot variant="live" />}
  trailing={<IconButton label="Stop focus timer" icon={<StopIcon weight="fill" />} />}
>
  <Counter value="24:58" />
  Write the changelog
</Pill>
<Pill variant="plain">Friday, 4 December</Pill>`}
      >
        <Stage tone="sunken">
          <SpecimenRow>
            <Specimen label="Solid">
              <Pill variant="solid" leading={<CalendarBlankIcon size={16} />}>
                Friday
              </Pill>
            </Specimen>
            <Specimen label="Solid button, hover">
              <Pill variant="solid" as="button" leading={<ImageIcon size={16} />} data-force="hover">
              Scenery
            </Pill>
            </Specimen>
            <Specimen label="Solid with a trailing button">
              <Pill
                variant="solid"
                leading={<Dot variant="live" />}
                trailing={<IconButton label="Stop focus timer" icon={<StopIcon weight="fill" />} />}
              >
                <Counter value="24:58" />
                Write the changelog
              </Pill>
            </Specimen>
            <Specimen label="Plain">
              <Pill variant="plain">Friday, 4 December</Pill>
            </Specimen>
            <Specimen label="Plain button, hover">
              <Pill variant="plain" as="button" data-force="hover">
                Open inbox
              </Pill>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "variant", type: '"glass" | "solid" | "plain"', description: "Default solid." },
            { name: "leading", type: "ReactNode", description: "A 24px round cell on the left, concentric with the pill's end. An icon, a Ring, a Dot." },
            { name: "trailing", type: "ReactNode", description: "After the label. The end padding shrinks to make room." },
            { name: "as", type: "\"span\" | \"button\"", description: "button makes it pressable: it shrinks on press and, for solid and plain, answers to hover. Default span." },
            { name: "asChild", type: "boolean", description: "Render a link with the pill look instead." },
          ]}
        />
      </Section>
    </>
  );
}
