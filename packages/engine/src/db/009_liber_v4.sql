-- Ready-made skill catalog identity, structured plan turn tracking, and durable idempotent confirmation settlements.

ALTER TABLE skills ADD COLUMN IF NOT EXISTS catalog_id text
  CHECK (catalog_id IS NULL OR catalog_id IN ('weekly-review', 'teach-me', 'cold-outreach', 'release-checklist', 'redstone-helper', 'meeting-prep'));
CREATE UNIQUE INDEX IF NOT EXISTS skills_catalog_id_unique ON skills (catalog_id) WHERE catalog_id IS NOT NULL;

ALTER TABLE turns ADD COLUMN IF NOT EXISTS has_structured_input boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS confirm_resolutions (
  ledger_id uuid NOT NULL REFERENCES ledger_active (id) ON DELETE CASCADE,
  part_index integer NOT NULL CHECK (part_index >= 0),
  status text NOT NULL CHECK (status IN ('confirmed', 'skipped')),
  summary text,
  resolved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ledger_id, part_index)
);
