import { Kbd } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function KbdPage() {
  return (
    <>
      <Section
        title="Keys"
        note="A quiet key cap on a pale tint. Letters, symbols and short words."
        code={`<Kbd>K</Kbd>
<Kbd>Ctrl</Kbd>
<p>Press <Kbd>Esc</Kbd> to close</p>

<Kbd variant="inverse">Ctrl K</Kbd> {/* on a dark tooltip */}`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Single">
              <Kbd>K</Kbd>
            </Specimen>
            <Specimen label="Word">
              <Kbd>Ctrl</Kbd>
            </Specimen>
            <Specimen label="Chord">
              <span className="flex items-center gap-1">
                <Kbd>Ctrl</Kbd>
                <Kbd>K</Kbd>
              </span>
            </Specimen>
            <Specimen label="In a sentence">
              <p className="text-body text-ink-2">
                Press <Kbd>Esc</Kbd> to close
              </p>
            </Specimen>
          </SpecimenRow>
        </Stage>
        <div className="bg-toast p-6 sm:p-8">
          <SpecimenRow>
            <Specimen label="Inverse, on a tooltip" dark>
              <span className="flex items-center gap-2 text-caption font-medium text-ink-inverse">
                Search <Kbd variant="inverse">Ctrl K</Kbd>
              </span>
            </Specimen>
          </SpecimenRow>
        </div>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "variant", type: '"default" | "inverse"', description: "inverse is for the dark tooltip. Default default." },
            { name: "children", type: "ReactNode", description: "The key." },
          ]}
        />
      </Section>
    </>
  );
}
