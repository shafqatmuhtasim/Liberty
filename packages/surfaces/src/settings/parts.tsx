import { Button, Card, cn } from "@liberty/ds";
import { useId } from "react";
import type { ReactElement, ReactNode } from "react";

/** A card of settings: rows on one raised surface, a hairline between each. */
export function SettingsCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Card padding="none" clip {...(className ? { className } : {})}>
      <div className="divide-y divide-line">{children}</div>
    </Card>
  );
}

/**
 * One setting as a row: its name and a quiet line on the start side, the control on the end. Under the room's
 * narrow width the control drops under the words.
 */
export function SettingRow({ title, description, control, children }: { title: string; description?: ReactNode; control?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 px-5 py-4">
      <div className="flex items-center justify-between gap-6 @max-room-narrow/horizon:flex-col @max-room-narrow/horizon:items-start @max-room-narrow/horizon:gap-3">
        <div className="min-w-0">
          <p className="text-body-sm font-medium text-ink">{title}</p>
          {description ? <p className="mt-0.5 max-w-130 text-label text-pretty text-ink-3">{description}</p> : null}
        </div>
        {control ? <div className="flex shrink-0 items-center gap-2">{control}</div> : null}
      </div>
      {children}
    </div>
  );
}

/**
 * A labelled control: the name above in Inter at 500, the control, and a hint under it, all wired together so the
 * hint is read after the name. The control is a render function that receives the id and the hint's id.
 */
export function FormField({
  label,
  hint,
  aside,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  /** At the end of the label row, such as a saved-key preview. */
  aside?: ReactNode;
  children: (ids: { readonly id: string; readonly describedBy: string | undefined }) => ReactElement;
  className?: string;
}) {
  const own = useId();
  const id = `${own}-control`;
  const hintId = hint ? `${own}-hint` : undefined;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.75", className)}>
      <div className="flex min-h-5 items-center justify-between gap-3">
        <label htmlFor={id} className="text-label font-medium text-ink">
          {label}
        </label>
        {aside ? <span className="shrink-0 text-caption text-ink-3">{aside}</span> : null}
      </div>
      {children({ id, describedBy: hintId })}
      {hint ? (
        <p id={hintId} className="text-caption text-pretty text-ink-3">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The bar that says there is something unsaved: a charcoal pill floating at the foot of the room with what will be
 * saved, Discard, and the save itself. It arrives when the form first changes and leaves once it is saved.
 */
export function SaveBar({
  open,
  note,
  saveLabel,
  saving,
  onSave,
  onDiscard,
}: {
  open: boolean;
  note: string;
  saveLabel: string;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  if (!open) return null;
  return (
    <div className="pointer-events-none sticky bottom-5 z-20 mt-8 flex justify-center max-sheet:bottom-24">
      <div
        role="region"
        aria-label="Unsaved changes"
        className="arrive pointer-events-auto flex max-w-full items-center gap-2 rounded-full bg-toast py-1.5 ps-4.5 pe-1.5 text-toast-ink shadow-floating"
      >
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent-bright" />
        <p className="me-2 min-w-0 truncate text-label font-medium">{note}</p>
        <Button variant="quiet" size="sm" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
        <Button variant="light" size="sm" loading={saving} onClick={onSave}>
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}

/** A quiet state while settings load, or when the server can't be reached, in the shape of what will be there. */
export function SettingsSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4">
      <div className="h-30 rounded-lg bg-sunken shadow-hairline" />
      <div className="grid grid-cols-2 gap-4 @max-split/horizon:grid-cols-1">
        <div className="h-64 rounded-lg bg-sunken shadow-hairline" />
        <div className="h-64 rounded-lg bg-sunken shadow-hairline" />
      </div>
    </div>
  );
}
