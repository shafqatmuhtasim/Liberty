import { Mark } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function MarkPage() {
  return (
    <>
      <Section
        title="Brands"
        note="Logo B1, the tight woven bloom. One petal, turned about the centre: six of them are Liberty, three are Liber, whose petal sits a little further out so three still read as one bloom at 12px. Both are drawn inline in currentColor, so they take the colour of the text around them. Never put one on a black tile."
        code={`<span className="block size-12">
  <Mark brand="liberty" />
</span>
<span className="block size-12">
  <Mark brand="liber" />
</span>`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Liberty, six petals">
              <span className="block size-12 text-ink"><Mark brand="liberty" label="Liberty" /></span>
            </Specimen>
            <Specimen label="Liber, three petals">
              <span className="block size-12 text-ink"><Mark brand="liber" label="Liber" /></span>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Tones"
        note="The colour of the mark is the colour of its text. A tone sets it: the accent for one earned moment, the ink, or the muted ink."
        code={`<Mark brand="liberty" tone="accent" />
<Mark brand="liber" tone="muted" />`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Liberty, accent">
              <span className="block size-12"><Mark brand="liberty" label="Liberty, accent" tone="accent" /></span>
            </Specimen>
            <Specimen label="Liberty, ink">
              <span className="block size-12"><Mark brand="liberty" label="Liberty, ink" tone="ink" /></span>
            </Specimen>
            <Specimen label="Liber, ink-3">
              <span className="block size-12"><Mark brand="liber" label="Liber, muted" tone="muted" /></span>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Small" note="Liberty is the app mark at the top of the sidebar, at 20px. Liber is 12px under each of its lines in the conversation.">
        <Stage tone="canvas">
          <SpecimenRow>
            <Specimen label="Liberty, 20px">
              <span className="block size-5 text-ink"><Mark brand="liberty" label="Liberty, small" /></span>
            </Specimen>
            <Specimen label="Liber, 12px">
              <span className="block size-3 text-ink-2"><Mark brand="liber" label="Liber, small" /></span>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "brand", type: '"liberty" | "liber" (required)', description: "Which mark: six petals, or three." },
            { name: "motion", type: '"still" | "bloom"', description: "Liber only. bloom: the three petals swell and brighten in turn while it works. Default still." },
            { name: "label", type: "string", description: "Names the mark for screen readers. Without it the mark is decoration." },
            { name: "tone", type: '"inherit" | "accent" | "ink" | "muted"', description: "The colour of the mark. Default inherit: the colour of the text around it." },
            { name: "className", type: "string", description: "Layout only. The mark fills the box it is in, so size the box: a span with size-12." },
          ]}
        />
      </Section>
    </>
  );
}
