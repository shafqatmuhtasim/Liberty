import { Card } from "@liberty/ds";
import type { CardPadding } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const PADDINGS: readonly CardPadding[] = ["none", "sm", "md", "lg"];

export function CardPage() {
  return (
    <>
      <Section
        title="Raised and inset"
        note="A raised card is white on the canvas with a 1px hairline and a whisper of lift, and 16px corners. An inset is a pale tint with 22px corners, so a raised card inside it, 6px in, stays concentric. A well is a recessed instrument cup, for a meter or a display."
        code={`<Card>
  <p>Write the changelog</p>
</Card>

<Card variant="floating">
  <p>Last night</p>
</Card>

<Card variant="inset">
  <p>Quiet inset</p>
</Card>

<Card variant="well">
  <p>Instrument well</p>
</Card>`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            <Specimen label="Raised">
              <Card className="w-56">
                <p className="text-body font-medium">Write the changelog</p>
                <p className="text-label text-ink-3">VaultShop 2.4</p>
              </Card>
            </Specimen>
            <Specimen label="Floating">
              <Card variant="floating" className="w-56">
                <p className="text-body font-medium">Last night</p>
                <p className="text-label text-ink-3">5h 50m of 8h</p>
              </Card>
            </Specimen>
            <Specimen label="Inset">
              <Card variant="inset" className="w-56">
                <p className="text-body font-medium">Quiet inset</p>
                <p className="text-label text-ink-3">For grouped content</p>
              </Card>
            </Specimen>
            <Specimen label="Well">
              <Card variant="well" className="w-56">
                <p className="text-body font-medium">Instrument well</p>
                <p className="text-label text-ink-3">For a meter or a display</p>
              </Card>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Concentric corners"
        note="The well is 22 and the card inside is 16, with 6px of padding between. Outer radius is inner radius plus the gap."
        code={`<Card variant="inset" padding="sm">
  <Card padding="md">Concentric</Card>
</Card>

<Card variant="inset" padding="sm" className="flex flex-col gap-1">
  <Card padding="md">Claude Code</Card>
  <Card padding="md">Codex</Card>
</Card>`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            <Specimen label="22 around 16">
              <Card variant="inset" padding="sm" className="w-64">
                <Card padding="md">
                  <p className="text-body font-medium">Concentric</p>
                  <p className="text-label text-ink-3">The gap stays even round the corner.</p>
                </Card>
              </Card>
            </Specimen>
            <Specimen label="Two cards in a well">
              <Card variant="inset" padding="sm" className="flex w-64 flex-col gap-1">
                <Card padding="md">
                  <p className="text-body">Claude Code</p>
                </Card>
                <Card padding="md">
                  <p className="text-body">Codex</p>
                </Card>
              </Card>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Padding"
        code={`<Card padding="none">Content</Card>
<Card padding="sm">Content</Card>
<Card padding="md">Content</Card>
<Card padding="lg">Content</Card>`}
      >
        <Stage tone="surface">
          <SpecimenRow>
            {PADDINGS.map((padding) => (
              <Specimen key={padding} label={padding}>
                <Card padding={padding} className="w-32">
                  <p className="text-label">Content</p>
                </Card>
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "variant", type: '"raised" | "floating" | "inset" | "well"', description: "Default raised. Radius 16, 16, 22 and 22. floating lifts higher, for a card over a picture. A well is recessed and cupped, with a lit lip." },
            { name: "padding", type: '"none" | "sm" | "md" | "lg"', description: "0, 6, 16 or 24px. Default md. sm is the gap of an inset that holds cards." },
            { name: "clip", type: "boolean", description: "Clips what is inside to the corners: a footer that runs edge to edge." },
            { name: "asChild", type: "boolean", description: "Render the child, such as a section or a list item, with the card's look." },
          ]}
        />
      </Section>
    </>
  );
}
