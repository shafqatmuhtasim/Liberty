import { Button } from "@liberty/ds";
import type { ButtonSize, ButtonVariant } from "@liberty/ds";
import { ArrowRightIcon, PlayIcon, TrashIcon } from "@phosphor-icons/react";
import { Props, Section, Specimen, SpecimenRow, Stage, StateTable } from "../parts";

const STATES = ["Rest", "Hover", "Pressed", "Focus", "Disabled", "Loading"] as const;

function cells(variant: ButtonVariant) {
  return [
    <Button key="rest" variant={variant}>
      Label
    </Button>,
    <Button key="hover" variant={variant} data-force="hover">
      Label
    </Button>,
    <Button key="pressed" variant={variant} data-force="pressed">
      Label
    </Button>,
    <Button key="focus" variant={variant} data-force="focus">
      Label
    </Button>,
    <Button key="disabled" variant={variant} disabled>
      Label
    </Button>,
    <Button key="loading" variant={variant} loading>
      Label
    </Button>,
  ];
}

const LIGHT_VARIANTS: readonly ButtonVariant[] = ["primary", "secondary", "ghost", "danger"];
const DARK_VARIANTS: readonly ButtonVariant[] = ["light", "quiet"];
const SIZES: readonly ButtonSize[] = ["xs", "sm", "md", "lg", "xl"];

export function ButtonPage() {
  return (
    <>
      <Section
        title="Variants and states"
        note="Hover only answers on a fine pointer. Pressed shrinks to 0.96 and is forced here with data-force, so the real styles draw it."
        code={`<Button variant="primary">Label</Button>
<Button variant="secondary">Label</Button>
<Button variant="ghost">Label</Button>
<Button variant="danger">Label</Button>
<Button variant="primary" disabled>Label</Button>
<Button variant="primary" loading>Label</Button>

{/* On the Lockdown dark context */}
<Button variant="light">Label</Button>
<Button variant="quiet">Label</Button>`}
      >
        <Stage>
          <StateTable
            caption="Primary, secondary, ghost and danger buttons in every state"
            states={STATES}
            rows={LIGHT_VARIANTS.map((name) => ({ name, cells: cells(name) }))}
          />
        </Stage>
        <Stage tone="lockdown">
          <StateTable
            dark
            caption="Light and quiet buttons on the dark Lockdown context, in every state"
            states={STATES}
            rows={DARK_VARIANTS.map((name) => ({ name, cells: cells(name) }))}
          />
        </Stage>
      </Section>

      <Section
        title="Sizes"
        note="28, 32, 38, 44 and 56 tall, every one a pill. The type steps with the height; 38 is the default."
        code={`<Button variant="primary" size="xs">Start</Button>
<Button variant="primary" size="sm">Start</Button>
<Button variant="primary" size="md">Start</Button>
<Button variant="primary" size="lg">Start</Button>
<Button variant="primary" size="xl">Start</Button>`}
      >
        <Stage>
          <SpecimenRow>
            {SIZES.map((size) => (
              <Specimen key={size} label={size}>
                <Button variant="primary" size={size}>
                  Start
                </Button>
              </Specimen>
            ))}
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Leading icon"
        note="The icon side has 2px less padding, because a glyph carries air inside its box. Icons are Phosphor regular, which matches 500 weight text."
        code={`import { PlayIcon } from "@phosphor-icons/react";

<Button variant="primary" icon={<PlayIcon weight="fill" />}>
  Start
</Button>`}
      >
        <Stage>
          <SpecimenRow>
            {SIZES.map((size) => (
              <Specimen key={size} label={size}>
                <Button variant="primary" size={size} icon={<PlayIcon weight="fill" />}>
                  Start
                </Button>
              </Specimen>
            ))}
            <Specimen label="secondary">
              <Button variant="secondary" icon={<ArrowRightIcon />}>
                Continue
              </Button>
            </Specimen>
            <Specimen label="danger">
              <Button variant="danger" icon={<TrashIcon />}>
                Forget it
              </Button>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Loading keeps its width"
        note="The label stays in place, invisible, so nothing around the button moves. Three dots blink in turn, the same language as Liber thinking."
        code={`<Button variant="primary">Save changes</Button>
<Button variant="primary" loading>Save changes</Button>`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Idle">
              <Button variant="primary">Save changes</Button>
            </Specimen>
            <Specimen label="Loading">
              <Button variant="primary" loading>
                Save changes
              </Button>
            </Specimen>
            <Specimen label="Secondary, loading">
              <Button variant="secondary" loading icon={<PlayIcon weight="fill" />}>
                Start
              </Button>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="Static and asChild"
        note="static turns the press shrink off. asChild gives a link the button's look."
        code={`<Button variant="secondary" static>
  Pressed
</Button>

<Button variant="primary" asChild icon={<ArrowRightIcon />}>
  <a href="#/colors">Colors</a>
</Button>`}
      >
        <Stage>
          <SpecimenRow>
            <Specimen label="Shrinks">
              <Button variant="secondary" data-force="pressed">
                Pressed
              </Button>
            </Specimen>
            <Specimen label="static">
              <Button variant="secondary" static data-force="pressed">
                Pressed
              </Button>
            </Specimen>
            <Specimen label="asChild">
              <Button variant="primary" asChild icon={<ArrowRightIcon />}>
                <a href="#/colors">Colors</a>
              </Button>
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "variant", type: '"primary" | "secondary" | "ghost" | "danger" | "light" | "quiet"', description: "Default secondary. light and quiet are for the dark Lockdown context." },
            { name: "size", type: '"xs" | "sm" | "md" | "lg" | "xl"', description: "Default md." },
            { name: "icon", type: "ReactNode", description: "A Phosphor icon before the label. Sized by size, drawn in currentColor." },
            { name: "loading", type: "boolean", description: "Keeps the width, shows three dots and ignores clicks. Sets aria-busy." },
            { name: "static", type: "boolean", description: "Turns the press shrink off." },
            { name: "asChild", type: "boolean", description: "Render the child element with the button's look." },
          ]}
        />
      </Section>
    </>
  );
}
