-- Liber v2 Stage 6: Compiled SHA-256 executable skills and generalized proactive routines.

ALTER TABLE skills
  ADD COLUMN IF NOT EXISTS program_runtime text CHECK (program_runtime IN ('node', 'python')),
  ADD COLUMN IF NOT EXISTS program_script text CHECK (program_script IS NULL OR length(program_script) BETWEEN 1 AND 32000),
  ADD COLUMN IF NOT EXISTS program_sha256 text,
  ADD COLUMN IF NOT EXISTS approved_program_sha256 text,
  ADD COLUMN IF NOT EXISTS program_capabilities jsonb NOT NULL DEFAULT '[]';

ALTER TABLE responsibilities
  ADD COLUMN IF NOT EXISTS compiled_skill_id uuid REFERENCES skills (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS event_trigger text,
  ADD COLUMN IF NOT EXISTS last_digest_hash text,
  ADD COLUMN IF NOT EXISTS quiet_when_unchanged boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS responsibilities_event_trigger
  ON responsibilities (event_trigger)
  WHERE status = 'active' AND event_trigger IS NOT NULL;

ALTER TABLE checks DROP CONSTRAINT IF EXISTS checks_trigger_check;
ALTER TABLE checks ADD CONSTRAINT checks_trigger_check
  CHECK (trigger IN ('schedule', 'manual', 'reconcile', 'accept', 'resume', 'event'));

ALTER TABLE briefings DROP CONSTRAINT IF EXISTS briefings_kind_check;
ALTER TABLE briefings ADD CONSTRAINT briefings_kind_check
  CHECK (kind IN ('first', 'scheduled', 'manual', 'routine'));
