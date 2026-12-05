import { HoldButton } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function HoldButtonPage() {
  const [times, setTimes] = useState(0);
  return (
    <>
      <Section
        title="States"
        note="For something you should not do by accident. It sits quiet on Lockdown's dark ground as a pale tint. While it is held a danger fill sweeps across at a steady pace, like a clock, and the button settles to 0.98."
        code={`<HoldButton onConfirm={unlock}>Hold to unlock</HoldButton>`}
      >
        <Stage tone="lockdown">
          <SpecimenRow>
            <Specimen label="Rest" dark>
              <HoldButton onConfirm={() => undefined}>Hold to unlock</HoldButton>
            </Specimen>
            <Specimen label="Held, filled" dark>
              <HoldButton onConfirm={() => undefined} data-holding="">
                Hold to unlock
              </HoldButton>
            </Specimen>
            <Specimen label="Focus" dark>
              <HoldButton onConfirm={() => undefined} data-force="focus">
                Hold to unlock
              </HoldButton>
            </Specimen>
            <Specimen label="Disabled" dark>
              <HoldButton onConfirm={() => undefined} disabled>
                Hold to unlock
              </HoldButton>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Hold it with the pointer, or with Enter or Space. Five seconds confirms. Let go sooner and the fill drains back in 200ms and nothing happens. The fill is the motion itself, so it still runs with reduced motion."
        code={`<HoldButton onConfirm={() => setTimes((n) => n + 1)}>Hold to confirm</HoldButton>`}
      >
        <Stage tone="lockdown">
          <div className="flex flex-wrap items-center gap-6">
            <HoldButton
              onConfirm={() => {
                setTimes((value) => value + 1);
              }}
            >
              Hold to confirm
            </HoldButton>
            <span role="status" className="text-label text-lock-ink-3">
              Confirmed {times} {times === 1 ? "time" : "times"}.
            </span>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "children", type: "string (required)", description: "What the button says. The fill repeats it in white." },
            { name: "onConfirm", type: "() => void (required)", description: "Called once, after five seconds held." },
            { name: "...button props", type: 'ComponentProps<"button">', description: "disabled and the rest. It takes layout classes only." },
          ]}
        />
      </Section>
    </>
  );
}
