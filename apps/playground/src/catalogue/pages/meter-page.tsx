import { Button, Meter } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function MeterPage() {
  const [value, setValue] = useState(40);
  return (
    <>
      <Section
        title="Sleep"
        note="A recessed well holding a row of cells, each lit cell terracotta with a fine dot screen printed over it. Here 5h 50m of 8h at 20 minutes a cell: seventeen and a half cells, the half shown as half. It comes in two heights."
        code={`<Meter label="Last night's sleep" value={72.9} valueText="5 hours 50 minutes of 8" />
<Meter label="Last night's sleep" value={72.9} size="sm" />`}
      >
        <Stage tone="canvas">
          <div className="flex max-w-md flex-col gap-6">
            <Specimen label="md, 20px">
              <Meter label="Last night’s sleep, md" value={(350 / 480) * 100} valueText="5 hours 50 minutes of 8" className="w-96 max-w-full" />
            </Specimen>
            <Specimen label="sm, 16px">
              <Meter label="Last night’s sleep, sm" value={(350 / 480) * 100} size="sm" valueText="5 hours 50 minutes of 8" className="w-96 max-w-full" />
            </Specimen>
          </div>
        </Stage>
      </Section>

      <Section
        title="A session, with a needle"
        note="Fifty-six cells at three minutes each for a Lockdown session. The needle marks where you are now, and the times sit under the cells."
        code={`<Meter
  label="Time into the lock"
  value={20}
  now={20}
  segments={56}
  labels={{ start: "09:41", now: "Now 10:15", end: "12:30" }}
/>`}
      >
        <Stage tone="canvas">
          <Meter label="Time into the lock, light" value={20} now={20} segments={56} labels={{ start: "09:41", now: "Now 10:15", end: "12:30" }} className="w-full max-w-2xl" />
        </Stage>
        <Stage tone="lockdown">
          <Meter label="Time into the lock, Lockdown" value={20} now={20} segments={56} labels={{ start: "09:41", now: "Now 10:15", end: "12:30" }} className="w-full max-w-2xl" />
        </Stage>
      </Section>

      <Section
        title="Filling"
        note="When the value changes the cells fade up one after the next, nine milliseconds apart, so a fill reads as a sweep with weight. Nothing is resized. Under reduced motion they change together."
        code={`const [value, setValue] = useState(40);

<Meter label="Progress" value={value} />
<Button onClick={() => setValue(100)}>100</Button>`}
      >
        <Stage tone="canvas">
          <SpecimenRow>
            <Specimen label={`${String(value)} percent`}>
              <Meter label="Progress" value={value} className="w-80" />
            </Specimen>
            <Specimen label="Change it">
              <div className="flex gap-2">
                {[0, 40, 100].map((n) => (
                  <Button
                    key={n}
                    size="sm"
                    onClick={() => {
                      setValue(n);
                    }}
                  >
                    {n}
                  </Button>
                ))}
              </div>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "Names the meter for screen readers. It is role=meter." },
            { name: "value", type: "number (required)", description: "How much is lit, 0 to 100. A cell lit in part shows how far into it the value is." },
            { name: "segments", type: "number", description: "How many cells. 24 for a night's sleep, 56 for a session tape. Default 24." },
            { name: "now", type: "number", description: "Where the needle stands, 0 to 100. Without it there is no needle." },
            { name: "size", type: '"sm" | "md"', description: "16 or 20px tall. Default md." },
            { name: "valueText", type: "string", description: "What the value means in words, for screen readers." },
            { name: "labels", type: "{ start?, now?, end? }", description: "Times or amounts under the cells. now needs a needle." },
          ]}
        />
      </Section>
    </>
  );
}
