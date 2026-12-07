import { Monogram } from "@liberty/ds";
import { BriefcaseIcon, CubeIcon, RocketLaunchIcon } from "@phosphor-icons/react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function MonogramPage() {
  return (
    <>
      <Section
        title="Letters"
        note="A space is a tile with the first letter of its name, or its own luminous orb. The place you are in is charcoal with a pale glyph, the same material as the primary pill; the others are a quiet tile with an ink glyph. The 38px tile has 12px corners."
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
        title="Orbs"
        note="A space can stand for itself as a luminous orb instead of a letter: a built-in space by name, or any hue in degrees. The place you are in lights up with a halo of its own colour."
        code={`<Monogram orb="zitemaker" current />
<Monogram orb="minecraft" />
<Monogram orb={310} />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            <Specimen label="Current">
              <Monogram orb="zitemaker" current />
            </Specimen>
            <Specimen label="minecraft">
              <Monogram orb="minecraft" />
            </Specimen>
            <Specimen label="startup">
              <Monogram orb="startup" />
            </Specimen>
            <Specimen label="life">
              <Monogram orb="life" />
            </Specimen>
            <Specimen label="Any hue, 310">
              <Monogram orb={310} />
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
            { name: "current", type: "boolean", description: "The place you are in: charcoal with a pale glyph, or a lit orb. Default false." },
            { name: "orb", type: "SpaceOrbSpec", description: "A space as a luminous orb instead of a letter: a built-in space by name, or a hue in degrees. Children are ignored." },
            { name: "size", type: '"xs" | "sm" | "md"', description: "20, 26 or 38px. Default md." },
          ]}
        />
      </Section>
    </>
  );
}
