ALTER TABLE responsibility_state ADD COLUMN IF NOT EXISTS prospecting_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_prospect_job_at timestamptz;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS responsibility_id uuid REFERENCES responsibilities(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS prospect_limit integer CHECK (prospect_limit BETWEEN 1 AND 15);
CREATE INDEX IF NOT EXISTS jobs_responsibility ON jobs (responsibility_id, status) WHERE responsibility_id IS NOT NULL;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS operator_options jsonb,
  ADD COLUMN IF NOT EXISTS render_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dispatch_started_at timestamptz;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS notification_suppressed_at timestamptz;
