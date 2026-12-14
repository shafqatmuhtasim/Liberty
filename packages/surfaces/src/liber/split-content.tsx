import type { StreamRef } from "@liberty/domain";
import type { ProvenanceSource } from "@liberty/domain";
import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import { getArtifact } from "../shell/artifacts/api";
import { ArtifactDetail } from "../shell/artifacts/detail";
import { splitTabKey } from "../shell/split-model";
import type { OperatorSplitTarget } from "../shell/split-model";
import { useOptionalSplit } from "../shell/split-context";
import { safeUrl } from "./decisions/permission-fields";
import { JobDetail } from "./jobs/job-detail";
import { WorkspacePanel } from "./workspace";

export type SkillView = ComponentType<{ readonly id: string; readonly source: "installed" | "catalog"; readonly stream: StreamRef }>;

/** Renders the cited source callout banner above the artifact view. */
export function CitedSourceBanner({ source, number }: { readonly source: ProvenanceSource; readonly number: number }) {
  const url = safeUrl(source.url);
  const name = source.title || source.url;
  return (
    <p
      role="note"
      className="mx-6 mt-3.5 truncate rounded-e-row border-s-2 border-accent bg-sunken px-3 py-1.5 text-label text-ink-2 @max-room-narrow/horizon:mx-4"
    >
      <span className="text-ink-3 tabular-nums">{`Source ${String(number)} · `}</span>
      {url === null ? (
        <span className="text-ink">{name}</span>
      ) : (
        <a
          className="text-ink underline decoration-line-2 underline-offset-3 transition-[text-decoration-color] duration-hover ease-out hover-fine:decoration-ink"
          href={url}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          referrerPolicy="no-referrer"
        >
          {name}
        </a>
      )}
      {source.status === "read" ? null : (
        <span className="text-attention-text">{source.status === "failed" ? " · Could not be read" : " · Not read"}</span>
      )}
    </p>
  );
}

/** The source a citation pointed at, kept above the document it came from. */
function CitedSource({ artifactId, index }: { readonly artifactId: string; readonly index: number }) {
  const [cited, setCited] = useState<{ readonly source: ProvenanceSource; readonly number: number } | null>(null);
  useEffect(() => {
    let live = true;
    setCited(null);
    void getArtifact(artifactId).then((res) => {
      if (!live || !res.ok) return;
      const sources = res.value.artifact.sources;
      const source = sources[index] ?? null;
      if (source === null) return;
      // Number read sources to match the citation index in chat (skipping unread/failed entries).
      const number = source.status === "read" ? sources.slice(0, index + 1).filter((each) => each.status === "read").length : index + 1;
      setCited({ source, number });
    });
    return () => {
      live = false;
    };
  }, [artifactId, index]);
  if (cited === null) return null;
  return <CitedSourceBanner source={cited.source} number={cited.number} />;
}

/** What the operator surface draws inside a side panel tab: a saved output, a background job or a skill. */
export function SplitContent({ target, stream, SkillSlot }: { readonly target: OperatorSplitTarget; readonly stream: StreamRef; readonly SkillSlot?: SkillView }) {
  const split = useOptionalSplit();
  const close = () => {
    split.closeSplitTab(splitTabKey(target));
  };
  switch (target.kind) {
    case "artifact": {
      const meta = split.getArtifactMeta?.(target.id);
      return (
        <div className="@container/horizon flex min-h-0 min-w-0 flex-1 flex-col">
          {target.sourceIndex === undefined ? null : <CitedSource artifactId={target.id} index={target.sourceIndex} />}
          <ArtifactDetail
            key={target.id}
            id={target.id}
            refreshKey={meta?.rev ?? 0}
            onLoaded={(art) => split.recordArtifactMeta?.(art.id, { rev: art.headRev, kind: art.kind, title: art.title })}
            showBack={false}
            onClose={close}
            onChanged={() => undefined}
            fileTools={(attach, art) => (
              <details className="py-3">
                <summary className="cursor-pointer text-body-sm text-ink">Process files or run a script job in Workspace</summary>
                <WorkspacePanel attach={attach} artifact={art} stream={stream} />
              </details>
            )}
          />
        </div>
      );
    }
    case "job":
      return (
        <JobDetail
          key={target.id}
          id={target.id}
          onOpenArtifact={(artifactId, title) => {
            split.openSplitTab({ kind: "artifact", id: artifactId }, title);
          }}
        />
      );
    case "skill":
      return SkillSlot ? <SkillSlot id={target.id} source={target.source} stream={stream} /> : <p className="p-5 text-label text-ink-3">Open this skill on the Skills page to read it.</p>;
  }
}
