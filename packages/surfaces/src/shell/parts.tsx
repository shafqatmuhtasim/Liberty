import { Monogram, cn } from "@liberty/ds";
import type { ReactNode } from "react";

/** The head of a section: its name, and at the end a note or an action. */
export function SectionHead({ title, children, className }: { title: string; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("mx-0.5 mb-2.5 flex min-h-7 items-center justify-between gap-3", className)}>
      <h2 className="text-body font-medium tracking-tight">{title}</h2>
      {children}
    </div>
  );
}

/** The count at the end of a section head, in the ink that reads over a picture. */
export function Tally({ children }: { children: ReactNode }) {
  return <span className="text-label font-medium text-ink-art tabular-nums">{children}</span>;
}

export type TagTone = "plain" | "accent" | "attention";

const TAG_TONE: Readonly<Record<TagTone, string>> = {
  plain: "bg-sunken text-ink-2",
  accent: "bg-accent-soft text-accent-text",
  attention: "bg-sunken text-attention-text",
};

/** A small tag on a line of meta. */
export function Tag({ icon, tone = "plain", children }: { icon?: ReactNode; tone?: TagTone; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5.5 shrink-0 items-center gap-1.25 rounded-full px-2 text-caption font-medium shadow-hairline", TAG_TONE[tone])}>
      {icon ? (
        <span aria-hidden="true" className="inline-grid">
          {icon}
        </span>
      ) : null}
      {children}
    </span>
  );
}

/** A small dot between two things on a line. */
export function Sep() {
  return <span aria-hidden="true" className="size-0.5 shrink-0 rounded-full bg-ink-4" />;
}

/** A calm empty state: a quiet tile, one line, and one line under it. */
export function Empty({ icon, title, line, children }: { icon: ReactNode; title: string; line: string; children?: ReactNode }) {
  return (
    <div className="arrive flex flex-col items-center gap-2 px-4 py-12 text-center">
      <Monogram size="md">{icon}</Monogram>
      <p className="text-body font-medium">{title}</p>
      <p className="max-w-80 text-label text-ink-3">{line}</p>
      {children ? <div className="mt-2">{children}</div> : null}
    </div>
  );
}

/** The body of a room under its picture. */
export function RoomBody({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-room px-9 pt-5.5 pb-24 @max-room-narrow/horizon:px-4 max-sheet:pb-56">{children}</div>;
}
