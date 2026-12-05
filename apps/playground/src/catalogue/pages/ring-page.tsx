import { Button, Ring } from "@liberty/ds";
import type { RingSize } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const SIZES: readonly RingSize[] = ["sm", "md", "lg"];

export function RingPage() {
  const [value, setValue] = useState(62);
  return (
    <>
      <Section
        title="Values"
        note="A conic fill with a see-through hole, so it sits on any surface. 0, 62 and 100."
        code={`<Ring value={0} label="Progress 0 percent" />
<Ring value={62} label="Progress 62 percent" />
<Ring value={100} label="Progress 100 percent" />`}
      >
        <Stage>
          <SpecimenRow>
            {[0, 62, 100].map((n) => (
              <Specimen key={n} label={`${n}`}>
                <Ring value={n} label={`Progress ${n} percent`} />
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Sizes"
        code={`<Ring value={62} size="sm" />
<Ring value={62} size="md" />
<Ring value={62} size="lg" />`}
      >
        <Stage>
          <SpecimenRow>
            {SIZES.map((size) => (
              <Specimen key={size} label={size}>
                <Ring value={62} size={size} label={`Progress, ${size}`} />
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Animated"
        note="Changes ease over 400ms. With reduced motion the value snaps."
        code={`const [value, setValue] = useState(62);

<Ring value={value} size="lg" label="Progress" />
<Button size="sm" onClick={() => setValue(100)}>100</Button>`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label={`${value}`}>
              <Ring value={value} size="lg" label="Progress" />
            </Specimen>
            <Specimen label="Change it">
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setValue(0)}>
                  0
                </Button>
                <Button size="sm" onClick={() => setValue(62)}>
                  62
                </Button>
                <Button size="sm" onClick={() => setValue(100)}>
                  100
                </Button>
              </div>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "value", type: "number", description: "0 to 100. Clamped." },
            { name: "size", type: '"sm" | "md" | "lg"', description: "16, 22 or 32px. The thickness scales with it. Default md." },
            { name: "label", type: "string", description: "Makes it a progressbar with this name. Without it the ring is decoration." },
          ]}
        />
      </Section>
    </>
  );
}
