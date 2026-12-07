import { Button, Toast, dismissToast, toast } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const NOTHING = () => undefined;

export function ToastPage() {
  const [undone, setUndone] = useState(0);
  const [count, setCount] = useState(0);
  return (
    <>
      <Section
        title="States"
        note="A deep charcoal pill with a message and, when there is one, an action. The action is a 28px pill on a soft wash, 8px in from the end."
        code={`<Toast>Copied #0a1a5c</Toast>
<Toast action={{ label: "Undo", onAction: undo }}>Cleared</Toast>`}
      >
        <Stage tone="canvas">
          <SpecimenRow>
            <Specimen label="Message">
              <Toast>Copied #0a1a5c</Toast>
            </Specimen>
            <Specimen label="With an action">
              <Toast action={{ label: "Undo", onAction: NOTHING }}>Moved to Done</Toast>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Toasts appear at the top centre of the window, 8px above their place, settling down in 240ms. They close after 4.2 seconds unless the pointer or focus is on one, or the tab is hidden, and a new toast takes the place of the one showing."
        code={`// Mount <Toaster /> once, near the root of the app.
toast("Copied #0a1a5c");

toast("Cleared", { action: { label: "Undo", onAction: restore } });

dismissToast();`}
      >
        <Stage tone="canvas">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              onClick={() => {
                setCount((value) => value + 1);
                toast(`Copied #0a1a5c, ${count + 1}`);
              }}
            >
              Show a toast
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                toast("Cleared 3 messages", {
                  action: {
                    label: "Undo",
                    onAction: () => {
                      setUndone((value) => value + 1);
                    },
                  },
                });
              }}
            >
              Show one with Undo
            </Button>
            <Button variant="ghost" onClick={() => { dismissToast(); }}>
              Close it
            </Button>
          </div>
          <p className="mt-4 text-label text-ink-3" data-testid="undone">
            Undone {undone} {undone === 1 ? "time" : "times"}
          </p>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "toast(message, options?)", type: "(string, ToastOptions) => number", description: "Shows a toast and returns its id. One showing already is replaced." },
            { name: "options.action", type: "{ label: string; onAction: () => void }", description: "A short action such as Undo. The toast closes after it runs." },
            { name: "options.duration", type: "number", description: "Milliseconds before it closes when nothing holds it. Default 4200." },
            { name: "dismissToast(id?)", type: "(number?) => void", description: "Closes the toast with this id, or the one showing." },
            { name: "Toaster", type: "component", description: "Mount once. A live region, role=status, that shows the current toast and keeps the clock." },
            { name: "Toast", type: "{ children: string; action?: ToastAction }", description: "The card itself, to show in a specimen." },
          ]}
        />
      </Section>
    </>
  );
}
