import { Mark } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function MarkPage() {
  return (
    <>
      <Section
        title="Brands"
        note="Liberty is four open folded rays. Liber is an eight-point burst. Both are flat shapes in currentColor, so they take the colour of the text around them. Never put one on a black tile."
        code={`<span className="block size-12">
  <Mark brand="liberty" tone="accent" />
</span>`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Liberty, cobalt">
              <span className="block size-12"><Mark brand="liberty" label="Liberty" tone="accent" /></span>
            </Specimen>
            <Specimen label="Liber, cobalt">
              <span className="block size-12"><Mark brand="liber" label="Liber" tone="accent" /></span>
            </Specimen>
            <Specimen label="Liberty, ink">
              <span className="block size-12"><Mark brand="liberty" label="Liberty" tone="ink" /></span>
            </Specimen>
            <Specimen label="Liber, ink-3">
              <span className="block size-12"><Mark brand="liber" label="Liber" tone="muted" /></span>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Faceted"
        note="Liberty's lit mark, with its own planes of colour. It is the app mark at the top of the rail, shown on paper."
        code={`<span className="block size-12"><Mark brand="liberty" faceted /></span>`}
      >
        <Stage tone="canvas">
          <SpecimenRow>
            <Specimen label="On canvas">
              <span className="block size-14">
                <Mark brand="liberty" faceted label="Liberty" />
              </span>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "brand", type: '"liberty" | "liber" (required)', description: "Which mark." },
            { name: "faceted", type: "boolean", description: "Liberty only. The faceted mark in its own colours. Default false, the flat mark in currentColor." },
            { name: "label", type: "string", description: "Names the mark for screen readers. Without it the mark is decoration." },
            { name: "tone", type: '"inherit" | "accent" | "ink" | "muted"', description: "The colour of the flat mark. Default inherit: the colour of the text around it." },
            { name: "className", type: "string", description: "Layout only. The mark fills the box it is in, so size the box: a span with size-12." },
          ]}
        />
      </Section>
    </>
  );
}
