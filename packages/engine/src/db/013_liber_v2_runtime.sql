-- Unified durable Run engine (Stage 5): live turns, parallel read-only subagents, and routines share `jobs`.

ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS parent_job_id uuid REFERENCES jobs (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS fanout_group_id uuid,
  ADD COLUMN IF NOT EXISTS run_mode text NOT NULL DEFAULT 'background'
    CHECK (run_mode IN ('live_turn', 'background', 'subagent', 'routine'));

CREATE INDEX IF NOT EXISTS jobs_parent ON jobs (parent_job_id) WHERE parent_job_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS jobs_fanout ON jobs (fanout_group_id) WHERE fanout_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS jobs_live_active ON jobs (stream_key, created_at DESC)
  WHERE run_mode = 'live_turn' AND status IN ('queued', 'running');
