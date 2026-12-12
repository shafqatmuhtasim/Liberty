import type { SkillDraftPayload, StreamRef } from "@liberty/domain";
import { Button, Card, CheckCircleIcon, ToneTag, WandIcon } from "@liberty/ds";
import { useState } from "react";
import { useOptionalShell } from "../../shell/context";
import { useOptionalSplit } from "../../shell/split-context";
import type { SkillsApi } from "./api";
import { useLiveSpaces } from "./catalog-scope";
import { draftFromPayload, scopeSummary, useSkillInChatDraft } from "./model";
import type { Skill, SkillDraft } from "./model";
import { SkillEditor } from "./skill-editor";
import { useSkillsSession } from "./skills-runtime";

export interface SkillDraftCardProps {
  readonly draft: SkillDraftPayload;
  readonly stream: StreamRef;
  /** Optional API override for tests. */
  readonly api?: SkillsApi;
}

/**
 * Inline chat card for Liber-authored `skill_draft` reply parts.
 * Always requires explicit owner review in `SkillEditor` before saving (never auto-creates enabled skills).
 */
export function SkillDraftCard({ draft, stream, api }: SkillDraftCardProps) {
  const [state, actions] = useSkillsSession(stream, api);
  const shell = useOptionalShell();
  const split = useOptionalSplit();
  const spaces = useLiveSpaces();
  const [reviewing, setReviewing] = useState(false);
  const [savedSkill, setSavedSkill] = useState<Skill | null>(null);

  const initial = draftFromPayload(draft, stream);
  const matchedSpace = draft.spaceId ? spaces.find((s) => s.id === draft.spaceId && s.lifecycle === "live") : undefined;

  const handleSave = async (edited: SkillDraft) => {
    const created = await actions.saveSkill(edited, null);
    if (!created) return;
    setSavedSkill(created);
    setReviewing(false);
  };

  if (savedSkill) {
    return (
      <Card padding="md">
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 text-body-sm text-ink">
            <CheckCircleIcon size={16} />
            <span>Saved “{savedSkill.title}”</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                split.openSplitTab({ kind: "skill", id: savedSkill.id, source: "installed" }, savedSkill.title);
              }}
            >
              Open skill
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!savedSkill.enabled || savedSkill.needsReview}
              onClick={() => {
                void shell?.startChatWithDraft(useSkillInChatDraft(savedSkill));
              }}
            >
              Use in a chat
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  if (reviewing) {
    return (
      <Card padding="md">
        <div className="flex flex-col gap-3">
          {state.error ? <p role="alert" className="text-body-sm text-attention-text">{state.error}</p> : null}
          <SkillEditor
            bare
            initial={initial}
            existing={null}
            lead="Drafted by Liber. Review the instructions and where it applies before saving."
            busy={state.busy}
            onSave={(edited) => void handleSave(edited)}
            onCancel={() => {
              setReviewing(false);
            }}
          />
        </div>
      </Card>
    );
  }

  return (
    <Card padding="md">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-flex shrink-0 text-ink-3">
            <WandIcon size={16} />
          </span>
          <h3 className="min-w-0 flex-1 truncate text-section text-ink">{initial.title || "Skill draft"}</h3>
          <ToneTag size="xs" tone="blue">
            Skill draft
          </ToneTag>
        </div>
        {initial.summary ? <p className="text-body-sm text-ink-2">{initial.summary}</p> : null}
        {initial.instructions ? (
          <p className="line-clamp-4 rounded-row bg-sunken px-3 py-2.5 text-body-sm whitespace-pre-wrap text-ink-2">
            {initial.instructions}
          </p>
        ) : null}
        <p className="text-caption text-ink-3">
          Applies: {matchedSpace ? `${matchedSpace.fields.name} · ` : ""}{scopeSummary(initial.scope)}
        </p>
        <div>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setReviewing(true);
            }}
          >
            Review &amp; save skill
          </Button>
        </div>
      </div>
    </Card>
  );
}
