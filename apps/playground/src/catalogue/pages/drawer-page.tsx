import { Button, ChipButton, Composer, Drawer, IconButton, Message, Presence, ProposalCard, Receipt, SHEET_QUERY, Thought, cn } from "@liberty/ds";
import { DiscordLogoIcon, SidebarSimpleIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Props, Section, Stage } from "../parts";

type Proposal = "open" | "added" | "dismissed";

export function DrawerPage() {
  // On a phone the drawer is a sheet over the page, so it starts closed there.
  const [open, setOpen] = useState(() => !matchMedia(SHEET_QUERY).matches);
  const [lines, setLines] = useState<readonly string[]>([]);
  const [proposal, setProposal] = useState<Proposal>("open");
  const [undone, setUndone] = useState(false);
  return (
    <>
      <Section
        title="Panel"
        note="A card in the layout that slides 24px in from the side while it fades, in 280ms on the drawer curve, and leaves in 200ms. Closed it is inert: nothing in it takes focus or is read. The body scrolls under soft fades. Escape inside it closes it."
        code={`<Drawer
  label="Liber"
  open={open}
  onOpenChange={setOpen}
  header={<Header onClose={() => setOpen(false)} />}
  footer={<Composer label="Message Liber" onSend={send} />}
>
  <Messages />
</Drawer>`}
      >
        <Stage tone="canvas">
          <div
            className={cn(
              "grid h-144 rounded-2xl",
              open ? "grid-cols-[minmax(0,1fr)_var(--container-drawer)] gap-x-2" : "grid-cols-[minmax(0,1fr)_0]",
            )}
          >
            <div className="flex min-w-0 flex-col items-start gap-3 rounded-2xl bg-surface p-5 shadow-raised">
              <p className="text-body font-medium">Today</p>
              <p className="text-label text-ink-3">The page keeps its place. Liber sits beside it.</p>
              <Button
                variant="secondary"
                icon={<SidebarSimpleIcon />}
                aria-pressed={open}
                onClick={() => {
                  setOpen((value) => !value);
                }}
              >
                {open ? "Hide Liber" : "Show Liber"}
              </Button>
              <p role="status" className="text-label text-ink-3">
                Drawer is {open ? "open" : "closed"}.
              </p>
            </div>
            <Drawer
              label="Liber"
              open={open}
              onOpenChange={setOpen}
              header={
                <div className="flex items-center gap-2.75 py-3 ps-4 pe-3">
                  <Presence size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="text-body leading-tight font-bold">Liber</p>
                    <p className="text-label text-ink-3">Looking at Today with you</p>
                  </div>
                  <IconButton
                    label="Hide Liber"
                    icon={<XIcon />}
                    onClick={() => {
                      setOpen(false);
                    }}
                  />
                </div>
              }
              footer={
                <div className="px-2.5 pt-1 pb-2.5">
                  <Composer
                    label="Message Liber"
                    onSend={(text) => {
                      setLines((all) => [...all, text]);
                    }}
                  />
                </div>
              }
            >
              <div className="flex min-h-full flex-col justify-end gap-3.5 px-4 pt-5.5 pb-3">
                <Message from="liber">Morning. You were up until 01:20, so I kept today to three things.</Message>
                <Receipt
                  state={undone ? "undone" : "done"}
                  onAction={() => {
                    setUndone((value) => !value);
                  }}
                >
                  Moved gym from 17:00 to 18:00
                </Receipt>
                <Message from="user">ugh the sign bug is lowkey scaring me</Message>
                <Thought seconds={4} />
                <Message
                  from="liber"
                  replies={
                    <>
                      <ChipButton>Shrink it</ChipButton>
                      <ChipButton>Not yet</ChipButton>
                    </>
                  }
                >
                  It's probably one listener that saves too early. Want only the first five minutes of it?
                </Message>
                <ProposalCard
                  source="From a Discord message, so I'm asking first"
                  sourceIcon={<DiscordLogoIcon size={14} />}
                  title="Add “Signs vanish after restart” to Minecraft"
                  state={proposal}
                  addedText="Added to Minecraft"
                  onAccept={() => {
                    setProposal("added");
                  }}
                  onDismiss={() => {
                    setProposal("dismissed");
                  }}
                  onUndo={() => {
                    setProposal("open");
                  }}
                />
                {lines.map((line, index) => (
                  // Lines are only ever appended, so position is a stable key.
                  <Message key={index} from="user">
                    {line}
                  </Message>
                ))}
              </div>
            </Drawer>
          </div>
        </Stage>
      </Section>

      <Section
        title="Bottom sheet"
        note="At 640px and below the same panel is a sheet fixed to the bottom with a grab handle. Pull the handle or the header down: it follows the pointer 1:1 and lets go of where the release velocity would carry it. Past 30% of its height it leaves; otherwise it springs back. Pulled up it resists. Grab it again while it is still moving and it carries on from where it is. Narrow the window to try it."
        code={`// Nothing to configure: below 641px the Drawer is a sheet.
// trackPointer() follows the pointer, project() decides where a release lands,
// spring() and rubberband() do the rest.`}
      >
        <Stage tone="canvas">
          <p className="text-label text-ink-3">Below 641px wide, Show Liber opens the sheet over the page.</p>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "Names the panel for screen readers." },
            { name: "open / onOpenChange", type: "boolean / (open) => void (required)", description: "Controlled. onOpenChange(false) is called on Escape inside the panel and when a sheet is dismissed." },
            { name: "header", type: "ReactNode", description: "The top row, with a name and a close button. On a phone it is also somewhere to grab the sheet." },
            { name: "footer", type: "ReactNode", description: "The row at the bottom, such as a Composer." },
            { name: "flush", type: "boolean", description: "A panel that sits flush in a frame: square corners and a hairline on its start edge, not a raised card." },
            { name: "glass", type: "boolean", description: "A translucent panel that lets the scene behind it through, for Lockdown." },
            { name: "children", type: "ReactNode (required)", description: "The scrolling body, with soft fades at its top and bottom." },
          ]}
        />
      </Section>
    </>
  );
}
