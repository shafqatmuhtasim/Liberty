-- Durable background jobs (F3). Additive: no existing table changes.
-- A job's request and steering words live only in ledger_active, reached through job_inputs, so forget()
-- erases them in one place. Forgetting any input nulls job_inputs.ledger_id, and the trigger below parks the
-- job as 'forgotten' and scrubs its checkpoint and progress in the same transaction.

CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  client_message_id uuid NOT NULL,
  stream_key text NOT NULL,
  stream jsonb NOT NULL,
  -- The Space authorized for the output at acceptance, or NULL for the conversation alone.
  space_id uuid,
  destination_key text NOT NULL,
  request_hash text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'running', 'waiting_capacity', 'done', 'failed', 'stopped', 'forgotten')),
  revision integer NOT NULL DEFAULT 1,
  checkpoint jsonb,
  checkpoint_revision integer,
  -- Step-authored, derived from external material: shown inert, never fed back as trusted text.
  progress text NOT NULL DEFAULT '',
  steps_done integer NOT NULL DEFAULT 0,
  attempt integer NOT NULL DEFAULT 0,
  lease_owner text,
  lease_expires_at timestamptz,
  run_after timestamptz NOT NULL DEFAULT now(),
  failures integer NOT NULL DEFAULT 0,
  error text,
  result_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  notified_at timestamptz,
  seen_at timestamptz,
  UNIQUE (client_message_id, stream_key, destination_key)
);
CREATE INDEX jobs_runnable ON jobs (run_after, created_at) WHERE status IN ('queued', 'waiting_capacity');
CREATE INDEX jobs_leased ON jobs (lease_expires_at) WHERE status = 'running';
CREATE INDEX jobs_unnotified ON jobs (finished_at) WHERE status = 'done' AND notified_at IS NULL;

-- Revision 1 is the request; each later revision is one steering message.
CREATE TABLE job_inputs (
  job_id uuid NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  client_message_id uuid NOT NULL UNIQUE,
  request_hash text NOT NULL,
  ledger_id uuid REFERENCES ledger_active (id) ON DELETE SET NULL,
  PRIMARY KEY (job_id, revision)
);
CREATE INDEX job_inputs_ledger ON job_inputs (ledger_id);

-- Exactly one result per job. Its words are a copy of an external ledger row that derives from every input,
-- so forgetting an input erases that row and this one with it.
CREATE TABLE job_results (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  job_id uuid NOT NULL UNIQUE REFERENCES jobs (id) ON DELETE CASCADE,
  ledger_id uuid NOT NULL REFERENCES ledger_active (id) ON DELETE CASCADE,
  space_id uuid,
  artifact_id text,
  revision integer NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Contentless history. Writers hold state_clock, so seq order is commit order and a cursor never skips a row.
CREATE TABLE job_events (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN (
    'accepted', 'claimed', 'reclaimed', 'progress', 'steered', 'waiting', 'retrying',
    'completed', 'failed', 'stopped', 'retried', 'forgotten', 'released', 'seen'
  )),
  revision integer NOT NULL,
  attempt integer NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX job_events_job ON job_events (job_id, seq);
CREATE UNIQUE INDEX job_events_one_completion ON job_events (job_id) WHERE kind = 'completed';

CREATE FUNCTION job_input_forgotten() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE jobs SET status = 'forgotten', checkpoint = NULL, checkpoint_revision = NULL, progress = '', error = NULL,
                  lease_owner = NULL, lease_expires_at = NULL, updated_at = now(),
                  finished_at = COALESCE(finished_at, now())
  WHERE id = NEW.job_id AND status <> 'forgotten';
  IF FOUND THEN
    INSERT INTO job_events (job_id, kind, revision, attempt)
    SELECT id, 'forgotten', revision, attempt FROM jobs WHERE id = NEW.job_id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER job_inputs_forgotten AFTER UPDATE OF ledger_id ON job_inputs
  FOR EACH ROW WHEN (OLD.ledger_id IS NOT NULL AND NEW.ledger_id IS NULL)
  EXECUTE FUNCTION job_input_forgotten();
