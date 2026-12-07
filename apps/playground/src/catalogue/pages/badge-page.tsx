import { Badge, cn } from "@liberty/ds";
import type { BadgeSurface } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const SURFACES: readonly { name: BadgeSurface; className: string }[] = [
  { name: "canvas", className: "bg-canvas" },
  { name: "surface", className: "bg-surface" },
  { name: "raised", className: "bg-raised" },
];

export function BadgePage() {
  return (
    <>
      <Section
        title="Counts"
        note="A small charcoal pill with pale Inter figures. Colour is for meaning, so a count carries none. Tabular, so 11 and 88 are the same width."
        code={`<Badge count={3} surface="raised" />
<Badge count={99} surface="raised" />
<Badge count={140} surface="raised" /> {/* shows 99+ */}`}
      >
        <Stage>
          <SpecimenRow>
            {[1, 3, 12, 99].map((count) => (
              <Specimen key={count} label={`${count}`}>
                <Badge count={count} surface="raised" />
              </Specimen>
            ))}
            <Specimen label="Over max">
              <Badge count={140} surface="raised" />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Surface ring"
        note="The ring is the colour of the surface under the badge, so it cuts a clean notch where it overlaps something."
        code={`<span className="relative">
  <Badge count={3} surface="canvas" className="absolute end-0 top-0" />
</span>`}
      >
        <Stage>
        <div className="flex flex-wrap gap-6">
          {SURFACES.map(({ name, className }) => (
            <div key={name} className={cn(className, "flex items-center gap-4 rounded-xl p-6 shadow-raised")}>
              <span className="relative inline-grid size-11 place-items-center rounded-lg bg-wash-2" aria-hidden="true">
                <Badge count={3} surface={name} className="absolute end-0 top-0" />
              </span>
              <span className="text-caption text-ink-3">{name}</span>
            </div>
          ))}
        </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "count", type: "number (required)", description: "The figure." },
            { name: "max", type: "number", description: "Above this the badge shows max+. Default 99." },
            { name: "surface", type: '"rail" | "canvas" | "surface" | "raised"', description: "What the badge sits on, for the ring: rail for the sidebar. Default canvas." },
          ]}
        />
      </Section>
    </>
  );
}
