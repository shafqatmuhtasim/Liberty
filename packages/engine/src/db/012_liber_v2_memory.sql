-- Liber v2 Stage 2: pg_trgm, English FTS indexes, first-class memory item migration, and cache-safe epoch_handoffs.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- English FTS + pg_trgm indexes across live items, artifacts, ledger messages, and decisions.
ALTER TABLE items ADD COLUMN IF NOT EXISTS tsv tsvector
  GENERATED ALWAYS AS (
    to_tsvector(
      'english',
      coalesce(fields ->> 'title', fields ->> 'name', fields ->> 'topic', fields ->> 'goal', '') || ' ' || body
    )
  ) STORED;
CREATE INDEX IF NOT EXISTS items_tsv_gin ON items USING gin (tsv) WHERE lifecycle = 'live';
CREATE INDEX IF NOT EXISTS items_trgm_gin ON items
  USING gin ((coalesce(fields ->> 'title', fields ->> 'name', fields ->> 'topic', fields ->> 'goal', '') || ' ' || left(body, 500)) gin_trgm_ops)
  WHERE lifecycle = 'live';
CREATE INDEX IF NOT EXISTS artifacts_trgm_gin ON artifacts
  USING gin ((title || ' ' || left(search_text, 500)) gin_trgm_ops)
  WHERE lifecycle = 'live';
CREATE INDEX IF NOT EXISTS ledger_tsv_en_gin ON ledger_active USING gin (to_tsvector('english', content));
CREATE INDEX IF NOT EXISTS thread_decisions_tsv_en_gin ON thread_decisions USING gin (to_tsvector('english', title || ' ' || body));

-- Idempotently promote legacy "Memory · <topic>" / "Memory:<topic>" notes into first-class typed memory items.
UPDATE items
SET kind = 'memory',
    fields = jsonb_build_object(
      'topic', coalesce(nullif(trim(regexp_replace(fields ->> 'title', '^Memory\s*[·:]\s*', '', 'i')), ''), 'General'),
      'category',
        CASE
          WHEN lower(fields ->> 'title') ~ '(off[- ]limits|core|identity|rule|principle|non-negotiable|name)' THEN 'core'
          WHEN lower(fields ->> 'title') ~ '(people|person|friend|wife|husband|partner|client|colleague|mentor|family)' THEN 'person'
          WHEN lower(fields ->> 'title') ~ '(project|agency|startup|company|zitemaker|pricing|business|product)' THEN 'project'
          WHEN lower(fields ->> 'title') ~ '(commit|promise|deadline|goal|target|boundary)' THEN 'commitment'
          WHEN lower(fields ->> 'title') ~ '(procedure|workflow|routine|process|how i|sop)' THEN 'procedure'
          WHEN lower(fields ->> 'title') ~ '(pattern|sleep|focus|habit|energy|schedule|rhythm)' THEN 'pattern'
          ELSE 'preference'
        END,
      'pinned', false,
      'confidence', 'stated',
      'validFrom', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
      'supersededBy', null
    ),
    labels = CASE
      WHEN labels ? 'title' THEN (labels - 'title') || jsonb_build_object('topic', labels -> 'title')
      ELSE labels
    END
WHERE kind = 'note'
  AND (fields ->> 'title' ~* '^Memory\s*[·:]');

-- Cache-safe Epoch Handoffs: written only on epoch cuts so KV prefix cache stays intact mid-epoch.
-- ON DELETE RESTRICT + derives lineage ensure forgetTx() cleanly purges any handoff referencing forgotten rows.
CREATE TABLE IF NOT EXISTS epoch_handoffs (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  stream_key       text NOT NULL,
  session_id       uuid NOT NULL REFERENCES sessions (id) ON DELETE RESTRICT,
  up_to_ledger_id  uuid NOT NULL REFERENCES ledger_active (id) ON DELETE RESTRICT,
  covered_count    int  NOT NULL CHECK (covered_count >= 1),
  summary          jsonb NOT NULL,
  summary_text     text NOT NULL,
  label            text NOT NULL CHECK (label IN ('user', 'assistant', 'external', 'os')),
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS epoch_handoffs_session ON epoch_handoffs (session_id, created_at DESC);

ALTER TABLE derives DROP CONSTRAINT IF EXISTS derives_child_kind_check;
ALTER TABLE derives ADD CONSTRAINT derives_child_kind_check
  CHECK (child_kind IN ('item', 'proposal', 'ledger', 'artifact', 'epoch_handoff'));
