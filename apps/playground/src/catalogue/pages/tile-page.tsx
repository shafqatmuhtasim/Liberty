import { Tile } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

function Face({ title, meta }: { title: string; meta: string }) {
  return (
    <>
      <span className="block text-body-sm leading-snug font-medium">{title}</span>
      <span className="mt-1.5 block text-caption text-ink-3">{meta}</span>
    </>
  );
}

export function TilePage() {
  const [column, setColumn] = useState("To do");
  return (
    <>
      <Section
        title="States"
        note="A raised card you press or pick up. It fills its column and reads from the start edge. It lifts on hover, eases down to 0.99 on press, and while it is being dragged (data-dragging) it floats above its neighbours with no transition, so it follows the pointer exactly."
        code={`<Tile>
  <span className="block text-body-sm font-medium">Signs vanish after restart</span>
  <span className="mt-1.5 block text-caption text-ink-3">2 players reporting</span>
</Tile>`}
      >
        <Stage tone="sunken">
          <SpecimenRow>
            <Specimen label="Rest">
              <div className="w-56">
                <Tile>
                  <Face title="Signs vanish after restart" meta="2 players reporting" />
                </Tile>
              </div>
            </Specimen>
            <Specimen label="Hover">
              <div className="w-56">
                <Tile data-force="hover">
                  <Face title="Signs vanish after restart" meta="2 players reporting" />
                </Tile>
              </div>
            </Specimen>
            <Specimen label="Pressed">
              <div className="w-56">
                <Tile data-force="pressed">
                  <Face title="Signs vanish after restart" meta="2 players reporting" />
                </Tile>
              </div>
            </Specimen>
            <Specimen label="Focus">
              <div className="w-56">
                <Tile data-force="focus">
                  <Face title="Signs vanish after restart" meta="2 players reporting" />
                </Tile>
              </div>
            </Specimen>
            <Specimen label="Dragging">
              <div className="w-56">
                <Tile data-dragging="">
                  <Face title="Signs vanish after restart" meta="2 players reporting" />
                </Tile>
              </div>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Row"
        note="variant row drops the card: a flat row in a hairline list that fills pale under the pointer. The list draws the one container and the hairlines between rows."
        code={`<ul className="overflow-hidden rounded-xs bg-raised shadow-raised">
  <li className="border-t border-line first:border-t-0"><Tile variant="row">…</Tile></li>
</ul>`}
      >
        <Stage tone="sunken">
          <ul className="flex w-72 flex-col overflow-hidden rounded-xs bg-raised shadow-raised">
            {["Signs vanish after restart", "Update the changelog"].map((title) => (
              <li key={title} className="border-t border-line first:border-t-0">
                <Tile variant="row">
                  <Face title={title} meta="VaultShop 2.4" />
                </Tile>
              </li>
            ))}
          </ul>
        </Stage>
      </Section>

      <Section
        title="Live"
        note="Press it and it moves on to the next column."
        code={`<Tile onClick={() => setColumn(next(column))}>…</Tile>`}
      >
        <Stage tone="sunken">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-56">
              <Tile
                onClick={() => {
                  setColumn((value) => (value === "To do" ? "Doing" : value === "Doing" ? "Done" : "To do"));
                }}
              >
                <Face title="Update the changelog" meta="VaultShop 2.4" />
              </Tile>
            </div>
            <span role="status" className="text-label text-ink-3">
              In {column}.
            </span>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "variant", type: '"card" | "row"', description: "card is a raised 8px card. row is a flat row inside a hairline list. Defaults to card." },
            { name: "...button props", type: 'ComponentProps<"button">', description: "A button. The type is button unless you say otherwise. data-dragging floats it. It takes layout classes only." },
          ]}
        />
      </Section>
    </>
  );
}
