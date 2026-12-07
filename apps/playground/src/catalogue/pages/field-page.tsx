import { Field } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

export function FieldPage() {
  const [text, setText] = useState("");
  return (
    <>
      <Section
        title="States"
        note="A single-line field: 38px tall, white and slightly recessed, with a 1px outline that passes 3:1 and darkens on hover. Focus draws the global charcoal ring. It has no visible label, so every field names itself with `label`."
        code={`<Field label="Your answer" placeholder="Your answer, rough is fine" />
<Field label="Your answer" defaultValue="Reads are more common" />
<Field label="Your answer" disabled placeholder="Your answer, rough is fine" />`}
      >
        <Stage tone="sunken">
          <SpecimenRow>
            <Specimen label="Rest">
              <Field label="Rest" placeholder="Your answer, rough is fine" />
            </Specimen>
            <Specimen label="Hover">
              <Field label="Hover" placeholder="Your answer, rough is fine" data-force="hover" />
            </Specimen>
            <Specimen label="Focus">
              <Field label="Focus" placeholder="Your answer, rough is fine" data-force="focus" />
            </Specimen>
            <Specimen label="Filled">
              <Field label="Filled" defaultValue="Reads are more common" />
            </Specimen>
            <Specimen label="Disabled">
              <Field label="Disabled" placeholder="Your answer, rough is fine" disabled />
            </Specimen>
          </SpecimenRow>
        </Stage>
      </Section>

      <Section
        title="On Lockdown's ground"
        note="The lock variant is the dark well you type a confession into on Lockdown's ground: 50px tall, 12px corners, a pale 1.5px outline and a deep inner shadow."
        code={`<Field variant="lock" label="Type the sentence" placeholder="Type it word for word" />`}
      >
        <Stage tone="lockdown">
          <div className="max-w-md">
            <Field variant="lock" label="Type the sentence" placeholder="Type it word for word" className="w-full" />
          </div>
        </Stage>
      </Section>

      <Section title="Live" note="Type to see the value come back." code={`<Field label="Park an idea" value={text} onChange={(event) => setText(event.target.value)} />`}>
        <Stage tone="raised">
          <div className="flex flex-wrap items-center gap-4">
            <Field
              label="Park an idea"
              placeholder="Drop a link or an idea"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
            <span role="status" className="text-label text-ink-3">
              {text ? `${text.length} characters` : "Nothing yet."}
            </span>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "label", type: "string (required)", description: "Names the field for screen readers. It becomes aria-label." },
            { name: "variant", type: '"default" | "lock"', description: "default is a white recessed field with a 3:1 outline. lock is the dark well on Lockdown's ground. Default default." },
            { name: "...input props", type: 'ComponentProps<"input">', description: "Value, onChange, placeholder and the rest. The type is text unless you say otherwise. It takes layout classes only." },
          ]}
        />
      </Section>
    </>
  );
}
