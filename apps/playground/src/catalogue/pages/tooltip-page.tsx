import { Button, IconButton, Tooltip } from "@liberty/ds";
import type { TooltipSide } from "@liberty/ds";
import { MagnifyingGlassIcon, ScissorsIcon, SidebarSimpleIcon } from "@phosphor-icons/react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const SIDES: readonly TooltipSide[] = ["top", "right", "bottom", "left"];

export function TooltipPage() {
  return (
    <>
      <Section
        title="Sides"
        note="Each tooltip is held open here. It fades in over 120ms and shifts 2px away from the trigger, leaves in 80ms."
        code={`<Tooltip label="Make it smaller" side="right">
  <IconButton label="Make it smaller" icon={<ScissorsIcon />} />
</Tooltip>`}
      >
        <Stage>
          <div className="flex flex-wrap items-center justify-around gap-x-20 gap-y-16 px-16 py-16">
            {SIDES.map((side) => (
              <Specimen key={side} label={side}>
                <Tooltip label="Make it smaller" side={side} open>
                  <IconButton label={`Make it smaller, ${side}`} icon={<ScissorsIcon />} />
                </Tooltip>
              </Specimen>
            ))}
          </div>
        </Stage>
      </Section>

      <Section
        title="Shortcut"
        note="A shortcut sits after the label on a dark key."
        code={`<Tooltip label="Search" shortcut="Ctrl K" side="right">
  <IconButton label="Search and commands" icon={<MagnifyingGlassIcon />} />
</Tooltip>`}
      >
        <Stage>
          <div className="px-16 py-12">
            <Specimen label="With a Kbd">
              <Tooltip label="Search" shortcut="Ctrl K" side="right" open>
                <IconButton label="Search and commands" icon={<MagnifyingGlassIcon />} />
              </Tooltip>
            </Specimen>
          </div>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Hover or focus a trigger. The first waits 260ms. Move to its neighbour within a moment and that one opens at once."
        code={`// Wrap the app once so neighbours open at once.
<TooltipProvider>
  <Tooltip label="Starts a five minute timer">
    <Button variant="secondary">Start</Button>
  </Tooltip>
</TooltipProvider>`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Three neighbours">
              <div className="flex items-center gap-1">
                <Tooltip label="Shrink this task" side="bottom">
                  <IconButton label="Shrink this task" icon={<ScissorsIcon />} />
                </Tooltip>
                <Tooltip label="Show or hide Liber" side="bottom">
                  <IconButton label="Show or hide Liber" icon={<SidebarSimpleIcon />} />
                </Tooltip>
                <Tooltip label="Search commands" shortcut="Ctrl K" side="bottom">
                  <IconButton label="Search commands" icon={<MagnifyingGlassIcon />} />
                </Tooltip>
              </div>
            </Specimen>
            <Specimen label="On a button">
              <Tooltip label="Starts a five minute timer" side="top">
                <Button variant="secondary">Start</Button>
              </Tooltip>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "The text. A name or a short verb phrase." },
            { name: "shortcut", type: "string", description: "Shown after the label in a Kbd." },
            { name: "side", type: '"top" | "right" | "bottom" | "left"', description: "Default top." },
            { name: "open", type: "boolean", description: "Controls it, for showing a specimen." },
            { name: "TooltipProvider", type: "wrap the app once", description: "Sets the 260ms first delay and the instant hand-off between neighbours." },
          ]}
        />
      </Section>
    </>
  );
}
