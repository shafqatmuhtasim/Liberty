import { Counter, cn } from "@liberty/ds";
import { DocSection, Subhead } from "../shell/doc-section";

const WEIGHTS = [
  { name: "Thin", value: 200, className: "font-extralight", use: "The Lockdown clock, set large" },
  { name: "Light", value: 300, className: "font-light", use: "Phone Lockdown clock, 60px" },
  { name: "Regular", value: 400, className: "font-normal", use: "Body text and descriptions" },
  { name: "Medium", value: 500, className: "font-medium", use: "Controls, labels, links and every room title" },
  { name: "Semibold", value: 600, className: "font-bold", use: "Group labels and headings in these docs" },
] as const;

const ALPHABET = ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz", "0123456789 .,:;!?&@#%()[]"] as const;

export function FontPage() {
  return (
    <>
      <DocSection title="Suisse Int'l" description="The one typeface, for every word and figure: the interface, Liber's lines, times, counters, shortcuts and code. Five self-hosted static weights (200 to 600), upright only, with built-in kerning.">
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

      <DocSection title="Counters" description="A live number is the same Suisse Int'l with tabular figures. It is set light and large for Lockdown's clock, where its seconds are a shade quieter than its hours and minutes.">
        <div className="flex flex-wrap items-end gap-x-16 gap-y-8 rounded-xl border border-line px-6 py-8 sm:px-8">
          <figure className="flex flex-col gap-3">
            <Counter value="24:58" />
            <figcaption className="text-caption text-ink-3">Counter, 13px</figcaption>
          </figure>
          <figure className="flex flex-col gap-3">
            <Counter value="2:49" size="xl" />
            <figcaption className="text-caption text-ink-3">Counter, 136px</figcaption>
          </figure>
        </div>
      </DocSection>

      <DocSection title="Only Suisse Int'l" description="No serif, no monospace, no pixel face and no italics are shipped, and none is faked. Code is set in Suisse Int'l. Emphasis, citations and icon tags all stay upright.">
        <p className="text-body text-ink-2">
          This <em>emphasised</em> word, this <i>icon-font tag</i>, this <cite>citation</cite> and this <code>inline code</code> all stay in upright Suisse Int'l.
        </p>
      </DocSection>
    </>
  );
}
