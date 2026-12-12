import type { SkillDraftPayload, StreamRef } from "@liberty/domain";
import { Button, Card, CheckCircleIcon, ToneTag, WandIcon } from "@liberty/ds";
import { useState } from "react";
import { useOptionalShell } from "../../shell/context";
import { useOptionalSplit } from "../../shell/split-context";
import type { SkillsApi } from "./api";
import { useLiveSpaces } from "./catalog-scope";
import { draftFromPayload, scopeSummary, skillInChatDraft } from "./model";
import type { SkillDraft, SkillScope } from "./model";
import { SkillEditor } from "./skill-editor";
import { useSkillsSession } from "./skills-runtime";

export interface SkillDraftCardProps {
  readonly draft: SkillDraftPayload;
  readonly stream: StreamRef;
  /** Optional API override for tests. */
  readonly api?: SkillsApi;
}

/** Where the draft applies, naming the real Space instead of counting it. */
function appliesTo(scope: SkillScope, spaceName: string | undefined): string {
  if (!spaceName) return scopeSummary(scope);
  const rest = { ...scope, spaceIds: [] };
  return rest.streams.length + rest.topics.length > 0 ? `${spaceName} · ${scopeSummary(rest)}` : spaceName;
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
  const [savedId, setSavedId] = useState<string | null>(null);

  const initial = draftFromPayload(draft, stream);
  // Read from the session, so a later toggle, rename or delete shows here too. Matching the writing
  // keeps a card that was scrolled away and back from offering a second save.
  const savedSkill = state.skills.find((s) =>
    savedId ? s.id === savedId : s.title === initial.title && s.instructions === initial.instructions,
  );
  const matchedSpace = draft.spaceId ? spaces.find((s) => s.id === draft.spaceId && s.lifecycle === "live") : undefined;

  const handleSave = async (edited: SkillDraft) => {
    const created = await actions.saveSkill(edited, null);
    if (!created) return;
    setSavedId(created.id);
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
                void shell?.startChatWithDraft(skillInChatDraft(savedSkill));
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
          Applies: {appliesTo(initial.scope, matchedSpace?.fields.name)}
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
