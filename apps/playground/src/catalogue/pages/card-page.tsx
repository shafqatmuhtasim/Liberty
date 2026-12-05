import { Card } from "@liberty/ds";
import type { CardPadding } from "@liberty/ds";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const PADDINGS: readonly CardPadding[] = ["none", "sm", "md", "lg"];

export function CardPage() {
  return (
    <>
      <Section
        title="Raised and inset"
        note="A raised card is white on paper with a soft cobalt shadow and 20px corners. An inset well is a pale tint with 26px corners, so a raised card inside it, 6px in, stays concentric."
        code={`<Card>
  <p>Write the changelog</p>
</Card>

<Card variant="inset">
  <p>Quiet well</p>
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
            <Specimen label="Inset">
              <Card variant="inset" className="w-56">
                <p className="text-body font-medium">Quiet well</p>
                <p className="text-label text-ink-3">For grouped content</p>
              </Card>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Concentric corners"
        note="The well is 20 and the card inside is 16, with 4px of padding between. Outer radius is inner radius plus the gap."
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
            <Specimen label="20 around 16">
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
            { name: "variant", type: '"raised" | "inset"', description: "Default raised. Radius 16 and 20." },
            { name: "padding", type: '"none" | "sm" | "md" | "lg"', description: "0, 4, 16 or 24px. Default md. sm is the gap of a well that holds cards." },
            { name: "asChild", type: "boolean", description: "Render the child, such as a section or a list item, with the card's look." },
          ]}
        />
      </Section>
    </>
  );
}
