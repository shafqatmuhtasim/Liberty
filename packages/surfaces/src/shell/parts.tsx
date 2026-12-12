import { CheckCircleIcon, Monogram, PlayIcon, cn } from "@liberty/ds";
import { useId } from "react";
import type { ReactNode } from "react";

/** The head of a section: its name, and at the end a note or an action. */
export function SectionHead({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("mx-0.5 mb-2.5 flex min-h-7 items-center justify-between gap-3", className)}>
      <h2 className="text-subhead">{title}</h2>
      {children}
    </div>
  );
}

/** The quiet count at the end of a section head, such as "0 of 3". */
export function Tally({ children }: { children: ReactNode }) {
  return <span className="text-body-sm text-ink-3 tabular-nums">{children}</span>;
}

export type TagTone = "plain" | "accent" | "attention" | "urgent";

const TAG_TONE: Readonly<Record<TagTone, string>> = {
  plain: "bg-sunken text-ink-2",
  accent: "bg-accent-soft text-accent-text",
  attention: "bg-sunken text-attention-text",
  urgent: "bg-tone-red-bg text-tone-red-fg",
};

/** A small tag on a line of meta. */
export function Tag({ icon, tone = "plain", children }: { icon?: ReactNode; tone?: TagTone; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5.5 shrink-0 items-center gap-1.25 rounded-tag px-2 text-caption", TAG_TONE[tone])}>
      {icon ? (
        <span aria-hidden="true" className="inline-grid">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}

export type StatusState = "done" | "doing" | "todo" | "off";

/**
 * Where a piece of work stands, as one small mark: done is an emerald tick, doing a blue play, still to do an
 * empty well, and off (dropped, or not met) the same well in a fainter ink.
 */
export function StatusMark({ state, size = 16 }: { state: StatusState; size?: 16 | 18 }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center",
        size === 18 ? "size-4.5" : "size-4",
        state === "done" ? "text-positive" : state === "doing" ? "text-accent" : state === "todo" ? "text-ink-3" : "text-ink-4",
      )}
    >
      {state === "done" ? (
        <CheckCircleIcon size={size} filled />
      ) : state === "doing" ? (
        <PlayIcon size={size} filled />
      ) : (
        <span className={cn("block rounded-full border border-control-line", size === 18 ? "size-3.5" : "size-3", state === "off" && "opacity-60")} />
      )}
    </span>
  );
}

/** A small dot between two things on a line. */
export function Sep() {
  return <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-ink-4" />;
}

/** A calm empty state: a quiet tile, one line, and one line under it. */
export function Empty({ icon, title, line, children }: { icon?: ReactNode; title: string; line: string; children?: ReactNode }) {
  return (
    <div className="arrive flex flex-col items-center gap-2 px-4 py-12 text-center">
      {icon ? <Monogram size="md">{icon}</Monogram> : null}
      <p className="text-subhead">{title}</p>
      <p className="max-w-80 text-label text-ink-3">{line}</p>
      {children ? <div className="mt-2">{children}</div> : null}
    </div>
  );
}

/**
 * A whole room with nothing in it yet: a plain heading, one line on what the room is for, and the first step under
 * it. It sits on the room's left edge at reading width, so it reads like the start of a page rather than a card.
 */
export function RoomEmpty({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="arrive flex w-full max-w-room-narrow flex-col pt-2 pb-12">
      <h2 id={id} className="text-heading text-ink">
        {title}
      </h2>
      <p className="mt-2 text-body text-pretty text-ink-2">{line}</p>
      {children ? <div className="mt-6">{children}</div> : null}
    </section>
  );
}

/** The body of a room under its picture: 32px in from the edge, the first heading 30px under the picture. */
export function RoomBody({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-room px-8 pt-7.5 pb-20 @max-room-narrow/horizon:px-4 @max-room-narrow/horizon:pt-5 max-sheet:pb-24">{children}</div>;
}
