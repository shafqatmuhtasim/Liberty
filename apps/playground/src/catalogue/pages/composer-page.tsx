import { Composer } from "@liberty/ds";
import { useState } from "react";
import { Cell, Props, Section, Stage } from "../parts";

const NOTHING = () => undefined;

export function ComposerPage() {
  const [sent, setSent] = useState<readonly string[]>([]);
  const [listening, setListening] = useState(false);
  return (
    <>
      <Section
        title="States"
        note="The send button waits for something to send. With voice on, the field gives way to a 22-bar waveform that only scales. While the field has focus the bar takes the charcoal focus ring."
        code={`<Composer label="Message Liber" onSend={send} />
<Composer label="Message Liber" defaultValue="Move gym to tomorrow" onSend={send} />
<Composer label="Message Liber" listening onSend={send} />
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
            <Cell label="Listening">
              <Composer label="Message Liber, listening" listening onSend={NOTHING} className="w-full min-w-0" />
            </Cell>
            <Cell label="Disabled">
              <Composer label="Message Liber, disabled" disabled defaultValue="Waiting for Liber" onSend={NOTHING} className="w-full min-w-0" />
            </Cell>
          </div>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Type and press Enter: the text is sent and the field clears. Press the microphone: the icon turns into a stop square as the old one shrinks and blurs away, and the waveform starts."
        code={`const [listening, setListening] = useState(false);

<Composer
  label="Message Liber"
  onSend={(text) => send(text)}
  listening={listening}
  onListeningChange={setListening}
/>`}
      >
        <Stage tone="sunken">
          <div className="flex max-w-md flex-col gap-4">
            <Composer
              label="Message Liber"
              onSend={(text) => {
                setSent((all) => [...all, text]);
              }}
              listening={listening}
              onListeningChange={setListening}
            />
            <p role="status" className="text-label text-ink-3">
              {listening ? "Listening" : sent.length > 0 ? `Sent: ${sent.join(" | ")}` : "Nothing sent yet."}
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
            { name: "listening / defaultListening / onListeningChange", type: "boolean / boolean / (listening) => void", description: "Voice on or off. Send while listening turns it off and does not call onSend." },
            { name: "placeholder", type: "string", description: "Default Ramble to Liber." },
            { name: "disabled", type: "boolean", description: "Disables the field, the microphone and send." },
            { name: "voiceLabel / listeningText / sendLabel", type: "string", description: "The words for the buttons and the waveform. The voice button keeps one name and says it is on with aria-pressed." },
          ]}
        />
      </Section>
    </>
  );
}
