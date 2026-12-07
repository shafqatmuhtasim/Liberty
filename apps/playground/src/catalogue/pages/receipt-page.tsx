import { Receipt } from "@liberty/ds";
import type { ReceiptState } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const NOTHING = () => undefined;

export function ReceiptPage() {
  const [state, setState] = useState<ReceiptState>("done");
  return (
    <>
      <Section
        title="States"
        note="Done: ink text with an emerald tick. Undone: the line goes quiet, says so, and offers Redo with a counter-clockwise arrow. The ghost button is 28px in a 36px row with 4px of padding: concentric."
        code={`<Receipt onAction={undo}>Cut today to two small things</Receipt>
<Receipt state="undone" onAction={redo}>Cut today to two small things</Receipt>`}
      >
        <Stage tone="sunken">
          <SpecimenRow>
            <Specimen label="Done">
              <Receipt onAction={NOTHING}>Cut today to two small things</Receipt>
            </Specimen>
            <Specimen label="Undone">
              <Receipt state="undone" onAction={NOTHING}>
                Cut today to two small things
              </Receipt>
            </Specimen>
            <Specimen label="Without an action">
              <Receipt>Moved gym from 17:00 to 18:00</Receipt>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Press Undo, then Redo. The line changes in place."
        code={`const [state, setState] = useState<ReceiptState>("done");

<Receipt state={state} onAction={() => setState(state === "done" ? "undone" : "done")}>
  Cut today to two small things
</Receipt>`}
      >
        <Stage tone="sunken">
          <Receipt
            state={state}
            onAction={() => {
              setState((value) => (value === "done" ? "undone" : "done"));
            }}
          >
            Cut today to two small things
          </Receipt>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "children", type: "ReactNode (required)", description: "What happened." },
            { name: "state", type: '"done" | "undone"', description: "Default done." },
            { name: "onAction", type: "() => void", description: "The Undo button, or Redo once undone. Without it there is no button." },
            { name: "actionLabel / undoneText", type: "string", description: "Change the words. Defaults Undo, Redo and Undone." },
            { name: "icon / tone", type: 'ReactNode / "positive" | "muted"', description: "Replace the check, for a receipt of something that is not a success. tone follows the state." },
          ]}
        />
      </Section>
    </>
  );
}
