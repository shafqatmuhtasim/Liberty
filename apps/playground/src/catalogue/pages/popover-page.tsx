import { Button, Pill, Popover, PopoverPanel, Ring } from "@liberty/ds";
import { CheckCircleIcon, ImageIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

function AgentRows() {
  return (
    <>
      <div className="flex items-center gap-2.5 rounded-lg p-2.5 text-label font-medium">
        <Ring value={62} />
        <div className="min-w-0 flex-1">
          <p>Claude Code in vaultshop</p>
          <p className="font-regular text-ink-3">Tracing the sign save path</p>
        </div>
        <Button variant="ghost" size="xs">
          While I wait
        </Button>
      </div>
      <div className="flex items-center gap-2.5 rounded-lg p-2.5 text-label font-medium">
        <CheckCircleIcon size={22} weight="fill" aria-hidden="true" className="shrink-0 text-positive" />
        <div className="min-w-0 flex-1">
          <p>Codex in zitemaker-site</p>
          <p className="font-regular text-ink-3">4 files changed, ready for review</p>
        </div>
        <Button variant="ghost" size="xs">
          Review later
        </Button>
      </div>
    </>
  );
}

export function PopoverPage() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Section
        title="The panel"
        note="A 26px panel with 6px of padding holds rows of 20, so the corners are concentric. The head row is a title and a quiet note."
        code={`<PopoverPanel>
  <Popover.Header title="Coding agents" meta="1 of 2 done" />
  <div className="flex items-center gap-2.5 rounded-lg p-2.5">
    <Ring value={62} />
    <p>Claude Code in vaultshop</p>
    <Button variant="ghost" size="xs">While I wait</Button>
  </div>
</PopoverPanel>`}
      >
        <Stage tone="sunken">
          <Specimen label="Popover.Header and two rows">
            <PopoverPanel>
              <Popover.Header title="Coding agents" meta="1 of 2 done" />
              <AgentRows />
            </PopoverPanel>
          </Specimen>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Click the pill: the panel scales from 0.96 about its trigger in 190ms and leaves in 130ms. Escape closes it and focus goes back to the pill. Press Enter on the pill instead and it appears at once."
        code={`<Popover
  label="Coding agents"
  trigger={
    <Pill variant="solid" as="button" leading={<Ring value={62} />}>
      2 agents
    </Pill>
  }
  open={open}
  onOpenChange={setOpen}
>
  <Popover.Header title="Coding agents" meta="1 of 2 done" />
  {rows}
</Popover>`}
      >
        <Stage tone="sunken">
          <SpecimenRow>
            <Specimen label={open ? "Open" : "Closed"}>
              <Popover
                label="Coding agents"
                open={open}
                onOpenChange={setOpen}
                trigger={
                  <Pill variant="solid" as="button" leading={<Ring value={62} />}>
                    2 agents
                  </Pill>
                }
              >
                <Popover.Header title="Coding agents" meta="1 of 2 done" />
                <AgentRows />
              </Popover>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Origin"
        note="Radix works out where the trigger is and the panel grows from that point: from its left edge when aligned to the start, from its right edge when aligned to the end."
        code={`<Popover label="Scenery" align="start" size="sm" trigger={…}>…</Popover>
<Popover label="Scenery" align="end" size="sm" trigger={…}>…</Popover>`}
      >
        <Stage tone="sunken">
          <div className="flex justify-between gap-6">
            <Popover
              label="Aligned to the start"
              align="start"
              size="sm"
              trigger={
                <Pill variant="solid" as="button" leading={<ImageIcon size={16} />}>
                  Align start
                </Pill>
              }
            >
              <Popover.Header title="Grows from the left" />
              <p className="px-2.5 pb-2.5 text-label text-ink-3">The origin is the trigger's left edge.</p>
            </Popover>
            <Popover
              label="Aligned to the end"
              align="end"
              size="sm"
              trigger={
                <Pill variant="solid" as="button" leading={<ImageIcon size={16} />}>
                  Align end
                </Pill>
              }
            >
              <Popover.Header title="Grows from the right" />
              <p className="px-2.5 pb-2.5 text-label text-ink-3">The origin is the trigger's right edge.</p>
            </Popover>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "Names the popover for screen readers." },
            { name: "trigger", type: "ReactElement (required)", description: "The element that opens it. A Pill, Button or IconButton." },
            { name: "children", type: "ReactNode", description: "The content. Start it with Popover.Header." },
            { name: "side / align", type: '"top" | "right" | "bottom" | "left" / "start" | "center" | "end"', description: "Where it sits against the trigger. Default bottom, end." },
            { name: "size", type: '"sm" | "md"', description: "340px or 372px wide, never wider than the room there is. Default md." },
            { name: "open / defaultOpen / onOpenChange", type: "boolean / boolean / (open) => void", description: "Controlled or uncontrolled." },
            { name: "origin", type: '"keyboard" | "pointer"', description: "Set when something other than the trigger opens it. A click or a key on the trigger sets it itself." },
            { name: "Popover.Header", type: "{ title: ReactNode; meta?: ReactNode }", description: "The head row: a title, and a quiet note at the end." },
            { name: "PopoverPanel", type: "{ size?: PopoverSize }", description: "The surface alone, to show a popover without a trigger." },
          ]}
        />
      </Section>
    </>
  );
}
