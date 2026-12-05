import { Swatch } from "@liberty/ds";
import { useState } from "react";
import { Props, Section, Specimen, SpecimenRow, Stage } from "../parts";

const TOKENS = ["ink", "ink-3", "surface", "sunken", "line-2", "accent", "positive", "danger"] as const;

export function SwatchPage() {
  const [pressed, setPressed] = useState("none");
  return (
    <>
      <Section
        title="Tokens"
        note="A chip of one colour token. Colours with some transparency sit on white, so a hairline or a wash still shows. Press one: it is a button."
        code={`<Swatch token="ink" label="Copy ink" onClick={copy} />
<Swatch token="line-2" label="Copy line-2" onClick={copy} />`}
      >
        <Stage>
          <div className="grid max-w-xl grid-cols-4 gap-4">
            {TOKENS.map((token) => (
              <figure key={token} className="flex flex-col gap-3">
                <Swatch
                  token={token}
                  label={`Press ${token}`}
                  onClick={() => {
                    setPressed(token);
                  }}
                />
                <figcaption className="text-caption text-ink-3">{token}</figcaption>
              </figure>
            ))}
          </div>
          <div className="pt-6">
            <SpecimenRow>
              <Specimen label="Last pressed">
                <span role="status" className="text-body text-ink-2">
                  {pressed}
                </span>
              </Specimen>
            </SpecimenRow>
          </div>
        </Stage>
      </Section>

      <Section title="Props">
        <Props
          rows={[
            { name: "token", type: "string (required)", description: 'A colour token without its prefix, such as "ink-2".' },
            { name: "label", type: "string (required)", description: 'What it does and what it is, such as "Copy ink, the main text colour".' },
            { name: "className", type: "string", description: "Layout only. The chip fills the width it is given and is 80px tall." },
          ]}
        />
      </Section>
    </>
  );
}
