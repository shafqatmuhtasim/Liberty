import { Composer } from "@liberty/ds";
import { useState } from "react";
import { Cell, Props, Section, Stage } from "../parts";

const NOTHING = () => undefined;

export function ComposerPage() {
  const [sent, setSent] = useState<readonly string[]>([]);
  return (
    <>
      <Section
        title="States"
        note="The send button waits for something to send. While the field has focus the bar takes the charcoal focus ring. Context that goes with the message sits at the top of the box; the plus, model and mode chips sit in the bottom row."
        code={`<Composer label="Message Liber" onSend={send} />
<Composer label="Message Liber" defaultValue="Move gym to tomorrow" onSend={send} />
<Composer label="Message Liber" above={<Chips />} onSend={send} />
<Composer label="Message Liber" disabled onSend={send} />`}
      >
        <Stage tone="sunken">
          <div className="grid gap-x-10 gap-y-8 md:grid-cols-2">
            <Cell label="Empty">
              <Composer label="Message Liber, empty" onSend={NOTHING} className="w-full min-w-0" />
            </Cell>
            <Cell label="Focus">
              <Composer label="Message Liber, focus" data-force="focus" onSend={NOTHING} className="w-full min-w-0" />
            </Cell>
            <Cell label="Typing">
              <Composer label="Message Liber, typing" defaultValue="Move gym to tomorrow" onSend={NOTHING} className="w-full min-w-0" />
            </Cell>
            <Cell label="With context">
              <Composer
                label="Message Liber, with context"
                above={<p className="px-4 pt-3 text-caption text-ink-2">Today</p>}
                onSend={NOTHING}
                className="w-full min-w-0"
              />
            </Cell>
            <Cell label="Disabled">
              <Composer label="Message Liber, disabled" disabled defaultValue="Waiting for Liber" onSend={NOTHING} className="w-full min-w-0" />
            </Cell>
          </div>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Type and press Enter: the text is sent and the field clears."
        code={`<Composer label="Message Liber" onSend={(text) => send(text)} />`}
      >
        <Stage tone="sunken">
          <div className="flex max-w-md flex-col gap-4">
            <Composer
              label="Message Liber"
              onSend={(text) => {
                setSent((all) => [...all, text]);
              }}
            />
            <p role="status" className="text-label text-ink-3">
              {sent.length > 0 ? `Sent: ${sent.join(" | ")}` : "Nothing sent yet."}
            </p>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "Names the text field for screen readers." },
            { name: "onSend", type: "(text: string) => void (required)", description: "Called with the trimmed text on Enter or the send button. The field clears." },
            { name: "value / defaultValue / onValueChange", type: "string / string / (value) => void", description: "Controlled or uncontrolled text." },
            { name: "above", type: "ReactNode", description: "Context that goes with the message, such as chips for what is attached. It sits at the top of the card." },
            { name: "controls", type: "ReactNode", description: "Quiet controls at the start of the bottom row: a plus menu, a model picker." },
            { name: "placeholder", type: "string", description: "Default Message Liber." },
            { name: "disabled", type: "boolean", description: "Disables the field and send." },
            { name: "sendLabel", type: "string", description: "The name of the send button." },
          ]}
        />
      </Section>
    </>
  );
}
