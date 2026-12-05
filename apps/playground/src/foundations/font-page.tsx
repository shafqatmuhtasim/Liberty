import { Counter, cn } from "@liberty/ds";
import { DocSection, Subhead } from "../shell/doc-section";
import { hrefOf } from "../router";

const WEIGHTS = [
  { name: "Regular", value: 400, className: "font-normal", use: "Body text and descriptions" },
  { name: "Medium", value: 500, className: "font-medium", use: "Controls, labels and links" },
  { name: "Semibold", value: 600, className: "font-bold", use: "Titles, headings and group labels" },
] as const;

const ALPHABET = ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789 .,:;!?&@#%()[]"] as const;

export function FontPage() {
  return (
    <>
      <DocSection title="Inter" description="The typeface for everything you read, Liber's lines included. One variable family, three weights, no italics. It is self-hosted, with the cv11 and ss01 alternates on.">
        <div className="flex flex-col gap-1 rounded-xl border border-line px-6 py-8 sm:px-8">
          {ALPHABET.map((line) => (
            <p key={line} className="text-heading text-ink break-all">
              {line}
            </p>
          ))}
        </div>
        <div className="flex flex-col gap-3">
          <Subhead>Weights</Subhead>
          <ul className="grid divide-y divide-line rounded-xl border border-line">
            {WEIGHTS.map((weight) => (
              <li key={weight.value} className="grid items-baseline gap-x-6 gap-y-1 px-6 py-5 sm:grid-cols-3">
                <span className="text-label text-ink-3 tabular-nums">
                  {weight.name}, {weight.value}
                </span>
                <span className={cn(weight.className, "text-subtitle text-ink sm:col-span-2")}>Liberty keeps today soft.</span>
                <span className="text-label text-ink-3 sm:col-start-2 sm:col-span-2">{weight.use}</span>
              </li>
            ))}
          </ul>
        </div>
      </DocSection>

      <DocSection title="Numbers" description="Figures are tabular wherever they change or line up, so a tick never moves its neighbours.">
        <div className="grid divide-y divide-line rounded-xl border border-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <div className="flex flex-col gap-2 px-6 py-6 sm:px-8">
            <span className="text-label text-ink-3">Proportional</span>
            <span className="text-display text-ink normal-nums">
              1,111
              <br />
              8,888
            </span>
          </div>
          <div className="flex flex-col gap-2 px-6 py-6 sm:px-8">
            <span className="text-label text-ink-3">Tabular, the default for counts and times</span>
            <span className="text-display text-ink tabular-nums">
              1,111
              <br />
              8,888
            </span>
          </div>
        </div>
      </DocSection>

      <DocSection title="Geist Pixel" description="The one other face. Live counters only: the agent timer, the focus timer and the Lockdown clock. It never sets a sentence.">
        <div className="flex flex-wrap items-end gap-x-16 gap-y-8 rounded-xl border border-line px-6 py-8 sm:px-8">
          <figure className="flex flex-col gap-3">
            <Counter value="24:58" />
            <figcaption className="text-caption text-ink-3">Counter, 13px</figcaption>
          </figure>
          <figure className="flex flex-col gap-3">
            <Counter value="09:41" size="xl" />
            <figcaption className="text-caption text-ink-3">Counter, 112px</figcaption>
          </figure>
        </div>
      </DocSection>

      <DocSection title="Serif" description="One serif, Lib Serif Display, for one moment in the app: the big room greeting and room titles. Liber speaks in Inter, in a bubble. The serif is not used in buttons, labels, tables or headings, and not on these pages beyond its own rows in the type scale.">
        <p className="text-body text-ink-3">
          See the serif tokens, set at their real sizes, in the{" "}
          <a href={hrefOf("/typography")} className="rounded-2xs font-medium text-accent">
            type scale
          </a>
          .
        </p>
      </DocSection>

      <DocSection title="No italics" description="No italic face is shipped and none is faked. Emphasis, citations and icon tags all stay upright.">
        <p className="text-body text-ink-2">
          This <em>emphasised</em> word, this <i>icon-font tag</i> and this <cite>citation</cite> all stay upright.
        </p>
      </DocSection>
    </>
  );
}
