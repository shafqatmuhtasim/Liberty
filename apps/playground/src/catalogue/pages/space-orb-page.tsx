import { SpaceOrb } from "@liberty/ds";
import type { SpaceName } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const SPACES: readonly SpaceName[] = ["zitemaker", "minecraft", "startup", "life"];

export function SpaceOrbPage() {
  return (
    <>
      <Section
        title="Spaces"
        note="An organic luminous orb for a space: a light and a deep stop of one hue, a specular highlight high left, a pool of depth low right and a rim of light low left, so it reads as a small sphere and not a flat dot. It is decoration beside the space's name, so a screen reader skips it unless you give it a label."
        code={`<SpaceOrb space="zitemaker" size="lg" />
<SpaceOrb space="minecraft" size="lg" />
<SpaceOrb space="startup" size="lg" />
<SpaceOrb space="life" size="lg" />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            {SPACES.map((space) => (
              <Specimen key={space} label={space}>
                <SpaceOrb space={space} size="lg" />
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Any hue"
        note="A space of your own is a hue in degrees. Its orb, its tint and its ink are all worked out from that one number."
        code={`<SpaceOrb space={20} size="lg" />
<SpaceOrb space={200} size="lg" />
<SpaceOrb space={310} size="lg" />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            {[20, 90, 160, 200, 250, 310].map((hue) => (
              <Specimen key={hue} label={`${String(hue)}°`}>
                <SpaceOrb space={hue} size="lg" />
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Sizes and states"
        note="11, 14, 18 and 28px. The space you are in lights up with a soft halo of its own colour. In Lockdown a space you are not working in drains of colour and dims."
        code={`<SpaceOrb space="minecraft" size="sm" lit />
<SpaceOrb space="minecraft" size="sm" dim />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            {(["xs", "sm", "md", "lg"] as const).map((size) => (
              <Specimen key={size} label={size}>
                <SpaceOrb space="startup" size={size} />
              </Specimen>
            ))}
            <Specimen label="lit">
              <SpaceOrb space="minecraft" size="lg" lit />
            </Specimen>
            <Specimen label="dim">
              <SpaceOrb space="minecraft" size="lg" dim />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "space", type: "SpaceName | number (required)", description: "zitemaker, minecraft, startup or life, or a hue in degrees." },
            { name: "size", type: '"xs" | "sm" | "md" | "lg" | "fill"', description: "11, 14, 18 or 28px; fill takes the size of its parent. Default sm." },
            { name: "lit", type: "boolean", description: "The space you are in: a soft halo of its own colour." },
            { name: "dim", type: "boolean", description: "A space that is held back: the colour drains and the orb dims." },
            { name: "label", type: "string", description: "Names the space for screen readers. Without it the orb is decoration." },
          ]}
        />
      </Section>
    </>
  );
}
