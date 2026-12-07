import { DotMatrix } from "@liberty/ds";
import { Props, Section, Specimen, Stage } from "../parts";

const STILL = [2, 3, 3, 5, 6, 4, 2, 3, 5, 7, 6, 5, 3, 2, 2, 4, 6, 7, 5, 4, 3, 3, 5, 6, 7, 6, 4, 2, 3, 4, 6, 5, 3, 2, 4, 5, 7, 6, 4, 3, 2, 3, 5, 6, 4, 3, 5, 7, 6, 5, 3, 4, 6, 7, 5, 3];

export function DotMatrixPage() {
  return (
    <>
      <Section
        title="Activity"
        note="A fine dot-matrix display drawn on a canvas into a recessed well. Lit dots are terracotta and brighten toward the newest column; unlit dots are a quiet grey. It is Claude Code's heartbeat. With no values it plays a gentle demo, one column every 600ms; the demo stops under reduced motion and while the tab is hidden."
        code={`<DotMatrix label="Claude Code activity, last two minutes" />`}
      >
        <Stage tone="raised">
          <div className="max-w-lg">
            <Specimen label="Demo">
              <DotMatrix label="Claude Code activity, demo" className="w-96 max-w-full" />
            </Specimen>
          </div>
        </Stage>
      </Section>

      <Section
        title="Your own values"
        note="Give it one number per second, oldest first, each from 0 to the rows. A display with values only ever shows them, and never moves by itself."
        code={`<DotMatrix label="Tool calls per second" values={values} />`}
      >
        <Stage tone="raised">
          <div className="max-w-lg">
            <Specimen label="Fixed values">
              <DotMatrix label="Tool calls per second" values={STILL} className="w-96 max-w-full" />
            </Specimen>
          </div>
        </Stage>
        <Stage tone="lockdown">
          <div className="max-w-lg">
            <Specimen label="On Lockdown's ground, lit ember" dark>
              <DotMatrix label="Tool calls per second, Lockdown" values={STILL} className="w-96 max-w-full" />
            </Specimen>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "Names the display for screen readers. It is role=img." },
            { name: "values", type: "number[]", description: "One per column, oldest first, each 0 to rows. Leave it out for the demo." },
            { name: "rows", type: "number", description: "Dots in a column. Default 7." },
            { name: "pitch", type: "number", description: "The distance between dot centres in CSS pixels. Default 4.4." },
            { name: "height", type: "number", description: "The height of the display in CSS pixels. Default 30." },
            { name: "paused", type: "boolean", description: "Stops the demo." },
          ]}
        />
      </Section>
    </>
  );
}
