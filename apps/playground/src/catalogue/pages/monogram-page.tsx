import { Monogram } from "@liberty/ds";
import { BriefcaseIcon, CubeIcon, RocketLaunchIcon } from "@phosphor-icons/react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function MonogramPage() {
  return (
    <>
      <Section
        title="Letters"
        note="A space is a tile with the first letter of its name. The space you are in is solid cobalt with a white letter; the others are a pale tint with a cobalt letter. The 38px tile has 13px corners."
        code={`<Monogram current>Z</Monogram>
<Monogram>M</Monogram>
<Monogram>S</Monogram>`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            <Specimen label="Current">
              <Monogram current>Z</Monogram>
            </Specimen>
            <Specimen label="Other">
              <Monogram>M</Monogram>
            </Specimen>
            <Specimen label="Other">
              <Monogram>S</Monogram>
            </Specimen>
            <Specimen label="Other">
              <Monogram>L</Monogram>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Icons"
        note="An owner can give a space an icon instead. The icon is a Phosphor regular glyph, sized to the tile."
        code={`<Monogram current><BriefcaseIcon /></Monogram>
<Monogram><CubeIcon /></Monogram>`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            <Specimen label="Current">
              <Monogram current>
                <BriefcaseIcon />
              </Monogram>
            </Specimen>
            <Specimen label="Other">
              <Monogram>
                <CubeIcon />
              </Monogram>
            </Specimen>
            <Specimen label="Other">
              <Monogram>
                <RocketLaunchIcon />
              </Monogram>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Sizes"
        note="38px in the rail, 26px beside a title and 20px inline in a row of meta. The small tiles take a 6px corner."
        code={`<Monogram size="md">Z</Monogram>
<Monogram size="sm">Z</Monogram>
<Monogram size="xs">Z</Monogram>`}
      >
        <Stage tone="raised">
          <SpecimenRow>
            <Specimen label="md, 38px">
              <Monogram size="md">Z</Monogram>
            </Specimen>
            <Specimen label="sm, 26px">
              <Monogram size="sm">Z</Monogram>
            </Specimen>
            <Specimen label="xs, 20px">
              <Monogram size="xs">Z</Monogram>
            </Specimen>
            <Specimen label="xs, current">
              <Monogram size="xs" current>
                Z
              </Monogram>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "children", type: "ReactNode", description: "The glyph: a letter, or a Phosphor icon, which takes the tile's size." },
            { name: "current", type: "boolean", description: "The place you are in: solid cobalt with a white glyph. Default false." },
            { name: "size", type: '"xs" | "sm" | "md"', description: "20, 26 or 38px. Default md." },
          ]}
        />
      </Section>
    </>
  );
}
