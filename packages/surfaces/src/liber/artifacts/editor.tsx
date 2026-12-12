import type { ArtifactKind } from "@liberty/domain";
import { utf8Bytes, validateBody, validateTitle } from "@liberty/domain";
import { Button, Field, Textarea } from "@liberty/ds";
import type { ReactNode } from "react";
import { useState } from "react";

export type EditResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

export interface EditorProps {
  readonly kind: ArtifactKind;
  readonly initialTitle: string;
  readonly initialBody: string;
  readonly saveLabel: string;
  readonly notice?: ReactNode;
  readonly onSave: (title: string, body: string) => Promise<EditResult>;
  readonly onDiscard?: () => void;
}

const HINT: Readonly<Record<ArtifactKind, string>> = {
  document: "Markdown",
  table: "CSV with a header row",
  sheet: "JSON: {\"v\":1,\"rows\":[[\"Item\",\"Cost\"],[\"A\",\"2\"]]}. Formulas start with =",
  slides: "Markdown. Separate slides with --- on its own line",
  chart: "JSON with categories and series",
  prototype: "One HTML page with inline CSS and JavaScript",
};

/** First problem with the words, or null. The server checks again; this only saves a round trip. */
export function problemWith(kind: ArtifactKind, title: string, body: string): string | null {
  const t = validateTitle(title);
  if (!t.ok) return t.error;
  const b = validateBody(kind, body);
  return b.ok ? null : b.error;
}

export function Editor({ kind, initialTitle, initialBody, saveLabel, notice, onSave, onDiscard }: EditorProps) {
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const problem = problemWith(kind, title, body);
  const changed = title !== initialTitle || body !== initialBody;

  const save = async () => {
    if (problem !== null || busy) return;
    setBusy(true);
    const result = await onSave(title.trim(), body);
    setBusy(false);
    setFailure(result.ok ? null : result.error);
  };

  return (
    <form
      aria-label="Edit output"
      className="flex min-h-0 flex-1 flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => {
        if (event.key.toLowerCase() === "s" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          void save();
        }
      }}
    >
      {notice}
      <Field
        label="Title"
        autoComplete="off"
        maxLength={200}
        value={title}
        onChange={(event) => {
          setTitle(event.target.value);
        }}
        className="w-full"
      />
      <Textarea
        label="Content"
        hideLabel
        fill
        rows={16}
        value={body}
        hint={`${HINT[kind]} · ${(utf8Bytes(body) / 1024).toFixed(1)} KB`}
        onChange={(event) => {
          setBody(event.target.value);
        }}
      />
      {problem !== null && changed ? <p role="alert" className="text-label text-attention-text">{problem}</p> : null}
      {failure !== null ? <p role="alert" className="text-label text-attention-text">{failure}</p> : null}
      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={problem !== null || busy || (!changed && onDiscard === undefined)} loading={busy} aria-keyshortcuts="Control+S">
          {saveLabel}
        </Button>
        {onDiscard ? (
          <Button variant="ghost" size="sm" onClick={onDiscard}>
            Discard
          </Button>
        ) : null}
      </div>
    </form>
  );
}
