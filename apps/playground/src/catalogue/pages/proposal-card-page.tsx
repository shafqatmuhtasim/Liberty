import { ProposalCard } from "@liberty/ds";
import type { ProposalState } from "@liberty/ds";
import { DiscordLogoIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Cell, Props, Section, Stage } from "../parts";

const NOTHING = () => undefined;
const TITLE = "Add “Signs vanish after restart” to Minecraft";

function Card({ state, onAccept = NOTHING, onDismiss = NOTHING, onUndo = NOTHING }: { state: ProposalState; onAccept?: () => void; onDismiss?: () => void; onUndo?: () => void }) {
  return (
    <ProposalCard
      source="From a Discord message, so I'm asking first"
      sourceIcon={<DiscordLogoIcon size={14} />}
      title={TITLE}
      detail="New VaultShop 2.4 task, linked to the failing test"
      state={state}
      addedText="Added to Minecraft"
      onAccept={onAccept}
      onDismiss={onDismiss}
      onUndo={onUndo}
      className="w-full max-w-sm"
    />
  );
}

export function ProposalCardPage() {
  const [state, setState] = useState<ProposalState>("open");
  return (
    <>
      <Section
        title="States"
        note="Open, with a primary and a ghost answer. Once answered it folds, by a layout transition on a spring with no bounce, into one line like a Receipt that says what happened and offers Undo."
        code={`<ProposalCard
  source="From a Discord message"
  sourceIcon={<DiscordLogoIcon size={14} />}
  title="Add “Signs vanish after restart” to Minecraft"
  state="open"
  addedText="Added to Minecraft"
  onAccept={accept}
  onDismiss={dismiss}
  onUndo={reopen}
/>`}
      >
        <Stage tone="sunken">
          <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
            <Cell label="Open">
              <Card state="open" />
            </Cell>
            <Cell label="Added">
              <Card state="added" />
            </Cell>
            <Cell label="Dismissed">
              <Card state="dismissed" />
            </Cell>
          </div>
        </Stage>
      </Section>

      <Section title="Live" note="Answer it, then undo.">
        <Stage tone="sunken">
          <Card
            state={state}
            onAccept={() => {
              setState("added");
            }}
            onDismiss={() => {
              setState("dismissed");
            }}
            onUndo={() => {
              setState("open");
            }}
          />
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "source / sourceIcon", type: "string / ReactNode (required)", description: "Where it came from, with a 14px icon." },
            { name: "title", type: "ReactNode (required)", description: "What is proposed." },
            { name: "detail", type: "ReactNode", description: "One line of what would change, in a small inset row under the title." },
            { name: "state", type: '"open" | "added" | "dismissed"', description: "open shows the card; the others show one line with Undo. Default open." },
            { name: "onAccept / onDismiss / onUndo", type: "() => void (required)", description: "The primary answer, the ghost answer, and Undo on the answered line." },
            { name: "acceptLabel / dismissLabel", type: "string", description: "Default Add task and Dismiss." },
            { name: "addedText / dismissedText", type: "string", description: "The answered line. Defaults Added and Dismissed." },
          ]}
        />
      </Section>
    </>
  );
}
