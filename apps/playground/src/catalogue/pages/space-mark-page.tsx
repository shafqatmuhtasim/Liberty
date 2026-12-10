import { SPACE_ICON_NAMES, SpaceMark } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function SpaceMarkPage() {
  return (
    <>
      <Section
        title="Letters"
        note="A Space is the first letter of its name, upper-cased, in Inter at 550. Its tile is a pale tint of the Space's hue with ink of the same hue; the Space you are in is the bevelled charcoal of the primary pill."
        code={`<SpaceMark name="Zitemaker" hue="zitemaker" current />
<SpaceMark name="Minecraft" hue="minecraft" />
<SpaceMark name="Startup" hue="startup" />
<SpaceMark name="Life" hue="life" />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            <Specimen label="Current">
              <SpaceMark name="Zitemaker" hue="zitemaker" current />
            </Specimen>
            <Specimen label="minecraft">
              <SpaceMark name="Minecraft" hue="minecraft" />
            </Specimen>
            <Specimen label="startup">
              <SpaceMark name="Startup" hue="startup" />
            </Specimen>
            <Specimen label="life">
              <SpaceMark name="Life" hue="life" />
            </Specimen>
            <Specimen label="Any hue, 200">
              <SpaceMark name="reading" hue={200} />
            </Specimen>
            <Specimen label="No hue">
              <SpaceMark name="Archive" />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Picked icons"
        note="An owner can pick one of eight drawn icons instead of the letter. They are the same 20px drawings as the rest of the set, shown at about half the tile."
        code={`<SpaceMark name="Zitemaker" hue="zitemaker" icon="code" current />
<SpaceMark name="Minecraft" hue="minecraft" icon="cube" />`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            {SPACE_ICON_NAMES.map((icon, index) => (
              <Specimen key={icon} label={index === 0 ? `${icon}, current` : icon}>
                <SpaceMark name={icon} icon={icon} hue={index * 45} current={index === 0} />
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Sizes"
        note="38px in the rail, 26px beside a title and 20px inline in a row of meta. The small tiles take a 6px corner, the large one 12px."
        code={`<SpaceMark name="Minecraft" hue="minecraft" size="md" />
<SpaceMark name="Minecraft" hue="minecraft" size="sm" />
<SpaceMark name="Minecraft" hue="minecraft" size="xs" />`}
      >
        <Stage tone="raised">
          <SpecimenRow>
            <Specimen label="md, 38px">
              <SpaceMark name="Minecraft" hue="minecraft" size="md" />
            </Specimen>
            <Specimen label="sm, 26px">
              <SpaceMark name="Minecraft" hue="minecraft" size="sm" />
            </Specimen>
            <Specimen label="xs, 20px">
              <SpaceMark name="Minecraft" hue="minecraft" size="xs" />
            </Specimen>
            <Specimen label="md, icon">
              <SpaceMark name="Minecraft" hue="minecraft" icon="cube" size="md" />
            </Specimen>
            <Specimen label="sm, icon">
              <SpaceMark name="Minecraft" hue="minecraft" icon="cube" size="sm" />
            </Specimen>
            <Specimen label="xs, icon">
              <SpaceMark name="Minecraft" hue="minecraft" icon="cube" size="xs" />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Lockdown"
        note="After dark the tint deepens and the ink lightens with the room, so a Space keeps its hue without glowing."
        code={`<div data-mode="lockdown">
  <SpaceMark name="Zitemaker" hue="zitemaker" current />
  <SpaceMark name="Minecraft" hue="minecraft" />
</div>`}
      >
        <Stage tone="lockdown">
          <SpecimenRow>
            <Specimen label="Current" dark>
              <SpaceMark name="Zitemaker" hue="zitemaker" current />
            </Specimen>
            <Specimen label="minecraft" dark>
              <SpaceMark name="Minecraft" hue="minecraft" />
            </Specimen>
            <Specimen label="startup, rocket" dark>
              <SpaceMark name="Startup" hue="startup" icon="rocket" />
            </Specimen>
            <Specimen label="No hue" dark>
              <SpaceMark name="Archive" />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "name", type: "string", description: "The Space's name. Its first letter is the mark unless an icon is picked." },
            { name: "icon", type: "SpaceIconName", description: "code, cube, rocket, heart, globe, terminal, layers or star, in place of the letter." },
            { name: "hue", type: "SpaceOrbSpec", description: "Tints the tile: a built-in space by name, or a hue in degrees. Without it the tile is neutral." },
            { name: "current", type: "boolean", description: "The Space you are in: charcoal with a pale glyph. Default false." },
            { name: "size", type: '"xs" | "sm" | "md"', description: "20, 26 or 38px. Default md." },
            { name: "label", type: "string", description: "Names the Space for screen readers when the mark stands alone. Without it the mark is hidden from them." },
          ]}
        />
      </Section>
    </>
  );
}
