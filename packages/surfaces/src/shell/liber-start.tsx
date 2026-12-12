import { Card, ChipButton, Composer } from "@liberty/ds";
import { useId } from "react";
import type { ReactNode } from "react";
import { useShell } from "./context";

/** One ready-made ask: what it says on the row, and the words Liber receives. */
export interface Starter {
  readonly label: string;
  readonly ask: string;
}

/**
 * A first screen in two columns on the room's leading edge: Liber on the wider start column, the ways to begin by
 * hand on the end column. It folds to one column when the room is narrower than a workbench split.
 */
export function StartGrid({ children }: { children: ReactNode }) {
  return <div className="arrive grid grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] items-start gap-8 pt-2 pb-12 @max-split/horizon:grid-cols-1">{children}</div>;
}

export interface LiberStartProps {
  readonly title: string;
  /** One line on what Liber does with what you type. */
  readonly line: string;
  /** Names the prompt field for screen readers. */
  readonly label: string;
  readonly placeholder: string;
  /** Turns what you typed into the message Liber gets. */
  readonly frame?: (text: string) => string;
  readonly starters: readonly Starter[];
}

/**
 * The start column: the question, one line, a prompt right on the canvas that opens Liber and sends at once, and
 * three ready-made asks under it as bare hairline rows, words only.
 */
export function LiberStart({ title, line, label, placeholder, frame, starters }: LiberStartProps) {
  const { ask } = useShell();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col">
      <h2 id={headingId} className="text-heading text-balance text-ink">
        {title}
      </h2>
      <p className="mt-2 max-w-150 text-body text-pretty text-ink-2">{line}</p>
      <Composer
        label={label}
        placeholder={placeholder}
        onSend={(text) => {
          ask(frame ? frame(text) : text);
        }}
        className="mt-6"
      />
      <ul aria-label="Suggested prompts" className="mt-5 flex flex-col gap-1.5">
        {starters.map((starter) => (
          <li key={starter.label}>
            <ChipButton
              variant="line"
              block
              onClick={() => {
                ask(starter.ask);
              }}
            >
              {starter.label}
            </ChipButton>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A way to begin by hand: its name and the form. A panel is one white container with a hairline, for a form with
 * several parts; plain sits straight on the canvas under a hairline, for a one-line form.
 */
export function StartCard({ title, plain = false, children }: { title: string; plain?: boolean; children: ReactNode }) {
  const id = useId();
  if (plain) {
    return (
      <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3 border-t border-line pt-5">
        <h3 id={id} className="text-section text-ink">
          {title}
        </h3>
        {children}
      </section>
    );
  }
  return (
    <Card variant="raised" padding="md" asChild>
      <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
        <h3 id={id} className="text-section text-ink">
          {title}
        </h3>
        {children}
      </section>
    </Card>
  );
}

/** The end column: the hand-made starts, stacked with space between them and nothing else. */
export function StartAside({ label, children }: { label: string; children: ReactNode }) {
  return (
    <aside aria-label={label} className="flex min-w-0 flex-col gap-6">
      {children}
    </aside>
  );
}
