-- Owner skills: reusable instruction workflows and scoped corrections (task 30), and the decisions that
-- keep repeated-work suggestions quiet once declined (task 31).
-- Privileged state, deliberately NOT items: no ChangeSet, model tool, or external document can reach it,
-- and role liber_ro has no view of it. A skill is text for the model's context; it carries no grant.

CREATE TABLE skills (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  kind text NOT NULL CHECK (kind IN ('workflow', 'correction')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 80),
  summary text NOT NULL DEFAULT '' CHECK (length(summary) <= 240),
  instructions text NOT NULL CHECK (length(instructions) BETWEEN 1 AND 4000),
  templates jsonb NOT NULL DEFAULT '[]',
  examples jsonb NOT NULL DEFAULT '[]',
  scope jsonb NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  origin text NOT NULL CHECK (origin IN ('owner', 'imported', 'suggestion')),
  revision integer NOT NULL DEFAULT 1,
  -- Set by forget(): a source message was erased, so the owner re-reads the text before it is used again.
  needs_review boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The messages a skill was proposed from. RESTRICT: a writer that bypassed forget() still fails.
CREATE TABLE skill_sources (
  skill_id uuid NOT NULL REFERENCES skills (id) ON DELETE CASCADE,
  ledger_id uuid NOT NULL REFERENCES ledger_active (id) ON DELETE RESTRICT,
  PRIMARY KEY (skill_id, ledger_id)
);
CREATE INDEX skill_sources_ledger ON skill_sources (ledger_id);

-- Suggestions themselves are never stored: they are derived from the ledger on demand, so forgetting a
-- message removes its evidence by construction. Only the owner's answer is kept, as bare message ids
-- (the same ids ledger_tombstone keeps), never as text.
CREATE TABLE skill_decisions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  decision text NOT NULL CHECK (decision IN ('declined', 'accepted')),
  member_ids uuid[] NOT NULL,
  decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX skill_decisions_members ON skill_decisions USING gin (member_ids);

CREATE TABLE skill_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  suggestions_paused boolean NOT NULL DEFAULT false,
  paused_until timestamptz
);
INSERT INTO skill_settings DEFAULT VALUES;
