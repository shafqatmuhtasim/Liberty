import { LinkIcon, Textarea } from "@liberty/ds";
import type { PermissionField } from "@liberty/ds";
import { useState } from "react";
import type { ReactNode } from "react";
import { DiscordLogo, GithubLogo, GmailLogo, ZitemakerLogo } from "../../shell/brand-logos";
import type { DecisionWire, PreviewField } from "./types";

export const safeUrl = (url: string | null | undefined): string | null =>
  url !== null && url !== undefined && /^https?:\/\//i.test(url) ? url : null;

const labelOf = (field: PreviewField, provider: string): string => (provider === "gmail" && field.key === "body" ? "Message" : field.label);

/** A long value scrolls inside the well, so the actions under it stay on screen. */
function LongValue({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div role="group" aria-label={label} tabIndex={0} className="max-h-60 overflow-y-auto whitespace-pre-wrap wrap-break-word scrollbar-quiet">
      {value}
    </div>
  );
}

/** Exactly what the server holds, field by field. Nothing here is summarised or rewritten. */
export function previewFields(decision: Pick<DecisionWire, "preview" | "account">): readonly PermissionField[] {
  return decision.preview.fields
    .filter((field) => field.value !== "")
    .map((field) => {
      const label = labelOf(field, decision.account.provider);
      return { key: field.key, label, value: field.multiline ? <LongValue label={label} value={field.value} /> : field.value };
    });
}

const VIA: Readonly<Record<string, { readonly logo: ReactNode; readonly words: (account: string) => string }>> = {
  gmail: { logo: <GmailLogo size={18} />, words: () => "Sends from your Gmail" },
  github: { logo: <GithubLogo size={18} />, words: () => "Posts with your GitHub account" },
  discord: { logo: <DiscordLogo size={18} />, words: () => "Posts to your Discord" },
  zitemaker: { logo: <ZitemakerLogo size={18} />, words: (account) => `Submits to ${account}` },
};

/** Whose account acts, with its mark. */
export function Attribution({ account }: { readonly account: DecisionWire["account"] }) {
  const via = VIA[account.provider];
  return (
    <>
      {via?.logo}
      <span className="min-w-0 wrap-break-word">{via ? via.words(account.label) : `Runs on ${account.label}`}</span>
    </>
  );
}

export function Why({ decision }: { readonly decision: DecisionWire }) {
  const links = decision.evidence.filter((e) => e.label.trim() !== "");
  if (decision.reason === "" && links.length === 0) return null;
  return (
    <div className="grid gap-1.5">
      {decision.reason === "" ? null : <p className="text-body-sm text-ink-2">{decision.reason}</p>}
      {links.length === 0 ? null : (
        <ul aria-label="Evidence" className="grid gap-1">
          {links.map((e, i) => {
            const url = safeUrl(e.url);
            return (
              <li key={`${e.label}-${String(i)}`} className="text-caption wrap-break-word text-ink-2">
                {url === null ? (
                  e.label
                ) : (
                  <a className="inline-flex items-center gap-1 underline underline-offset-2" href={url} target="_blank" rel="noopener noreferrer">
                    <LinkIcon size={12} />
                    {e.label}
                  </a>
                )}
                {e.note ? ` · ${e.note}` : ""}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The fields the server lets the owner rewrite. Saving sends only what changed, against the version on screen. */
export function PermissionEditor({
  id,
  fields,
  onSave,
}: {
  readonly id: string;
  readonly fields: readonly PreviewField[];
  readonly onSave: (changes: Readonly<Record<string, string>>) => void;
}) {
  const [values, setValues] = useState<Readonly<Record<string, string>>>(() => Object.fromEntries(fields.map((f) => [f.key, f.value])));
  const set = (key: string, value: string) => {
    setValues((held) => ({ ...held, [key]: value }));
  };
  return (
    <form
      id={id}
      aria-label="Edit before deciding"
      className="mt-1 grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(Object.fromEntries(fields.filter((f) => values[f.key] !== f.value).map((f) => [f.key, values[f.key] ?? ""])));
      }}
    >
      {fields.map((f) => (
        <Textarea
          key={f.key}
          label={f.label}
          rows={f.multiline ? 6 : 1}
          autoGrow
          value={values[f.key] ?? ""}
          onChange={(event) => {
            set(f.key, event.target.value);
          }}
        />
      ))}
      <p className="text-caption text-ink-3">Saving makes a new version. You allow that version, not the old one.</p>
    </form>
  );
}
