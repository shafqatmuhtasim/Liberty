import { Button, NavItem, cn } from "@liberty/ds";
import { useEffect, useState } from "react";
import { getRevision, listRevisions, restoreRevision } from "./api";
import type { ArtifactWire, RevisionBodyWire, RevisionWire } from "./model";
import { sizeText, when } from "./model";
import { PreviewFrame } from "./preview";

const WHO = { user: "You", assistant: "Liber", os: "Liberty" } as const;

function describe(r: RevisionWire): string {
  if (r.restoredFrom !== null) return `Restored from revision ${String(r.restoredFrom)}`;
  return r.note ?? (r.rev === 1 ? "First version" : "Edited");
}

/** Every version, newest first. Restoring adds a new head, so nothing written later is lost. */
export function History({ art, onChanged }: { art: ArtifactWire; onChanged: (next: ArtifactWire) => void }) {
  const [revisions, setRevisions] = useState<readonly RevisionWire[] | null>(null);
  const [rev, setRev] = useState<number | null>(null);
  const [shown, setShown] = useState<RevisionBodyWire | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void listRevisions(art.id).then((res) => {
      if (live) setRevisions(res.ok ? res.value.revisions : []);
    });
    return () => {
      live = false;
    };
  }, [art.id, art.headRev]);

  useEffect(() => {
    if (rev === null) return;
    let live = true;
    void getRevision(art.id, rev).then((res) => {
      if (live) setShown(res.ok ? res.value.revision : null);
    });
    return () => {
      live = false;
    };
  }, [art.id, rev]);

  const restore = async () => {
    if (rev === null) return;
    const res = await restoreRevision(art.id, rev, art.headRev);
    if (res.ok) {
      setMessage(`Restored revision ${String(rev)} as revision ${String(res.value.artifact.headRev)}.`);
      setRev(null);
      onChanged(res.value.artifact);
    } else {
      setMessage(res.status === 409 ? "This changed since you opened it. Reload and try again." : res.error);
    }
  };

  return (
    <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <nav aria-label="Revisions" className="flex min-h-0 flex-col gap-0.5 overflow-y-auto scrollbar-quiet">
        {(revisions ?? []).map((r) => (
          <NavItem
            key={r.rev}
            label={`Revision ${String(r.rev)}${r.rev === art.headRev ? " · current" : ""}`}
            current={rev === r.rev}
            trailing={WHO[r.author]}
            onClick={() => {
              setRev(r.rev);
              setMessage(null);
            }}
          />
        ))}
        {revisions === null ? <p className="px-2.5 py-3 text-label text-ink-3">Loading history.</p> : null}
      </nav>
      <div className={cn("flex min-h-0 flex-col gap-3", rev === null && "justify-center")}>
        {message !== null ? <p role="status" className="text-label text-ink-2">{message}</p> : null}
        {rev === null || shown === null || shown.rev !== rev ? (
          <p className="text-center text-label text-ink-3">Pick a revision to read it.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-subhead">{shown.title}</p>
              <p className="text-caption text-ink-3 tabular-nums">
                {WHO[shown.author]} · {when(shown.createdAt)} · {sizeText(shown.bytes)} · {describe(shown)}
              </p>
              <span className="flex-1" />
              {shown.rev !== art.headRev ? (
                <Button variant="secondary" size="sm" disabled={!shown.intact} onClick={() => void restore()}>
                  Restore this version
                </Button>
              ) : null}
            </div>
            {shown.intact ? null : <p role="alert" className="text-label text-attention-text">This revision did not come back intact and cannot be restored.</p>}
            <PreviewFrame kind={art.kind} title={shown.title} body={shown.body} label={shown.label} version={`${art.id}:${String(shown.rev)}`} />
          </>
        )}
      </div>
    </div>
  );
}
