-- Standing responsibilities, typed automations and reminders, pipeline checks, review items,
-- briefings and notification decisions. Self-contained: it references no other milestone's tables.
-- The legacy `triggers`, `trigger_fire` and `outbox` tables are neither read nor written here, so
-- their old free-text rows stay inert.

CREATE TABLE responsibilities (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  status text NOT NULL CHECK (status IN ('proposed', 'active', 'paused', 'ended', 'declined')),
  terms jsonb NOT NULL,
  -- Scope or budget edits to an accepted responsibility wait here until the owner consents.
  pending_terms jsonb,
  proposed_by text NOT NULL CHECK (proposed_by IN ('liber', 'owner')),
  origin jsonb,
  origin_key text UNIQUE,
  tainted boolean NOT NULL DEFAULT false,
  -- Bumped by every change that must void work already in flight (accept, pause, resume, end, consent).
  epoch integer NOT NULL DEFAULT 0,
  accepted_at timestamptz,
  paused_at timestamptz,
  ended_at timestamptz,
  end_reason text,
  declined_at timestamptz,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
CREATE INDEX responsibilities_status ON responsibilities (status);

CREATE TABLE automations (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  kind text NOT NULL CHECK (kind IN ('reminder', 'schedule', 'event')),
  title text NOT NULL,
  why text NOT NULL DEFAULT '',
  created_by text NOT NULL CHECK (created_by IN ('owner', 'liber', 'responsibility')),
  -- NULL for an independent rule: ending a responsibility never touches it.
  responsibility_id uuid REFERENCES responsibilities (id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('proposed', 'active', 'paused', 'done', 'cancelled', 'declined')),
  rule jsonb,
  event jsonb,
  action jsonb NOT NULL,
  next_due_at timestamptz,
  last_fired_at timestamptz,
  fire_count integer NOT NULL DEFAULT 0,
  origin jsonb,
  origin_key text UNIQUE,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  CHECK ((kind = 'event') = (rule IS NULL)),
  CHECK ((kind = 'event') = (event IS NOT NULL))
);
CREATE INDEX automations_due ON automations (next_due_at) WHERE status = 'active' AND next_due_at IS NOT NULL;
CREATE INDEX automations_owner ON automations (responsibility_id);

-- One row per rule and scheduled instant (or source revision). Two workers racing for the same
-- instant meet at this primary key; exactly one inserts.
CREATE TABLE automation_fires (
  automation_id uuid NOT NULL REFERENCES automations (id) ON DELETE CASCADE,
  occurrence_key text NOT NULL,
  scheduled_for timestamptz,
  fired_at timestamptz NOT NULL,
  late_ms bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (automation_id, occurrence_key)
);

CREATE TABLE responsibility_state (
  responsibility_id uuid PRIMARY KEY REFERENCES responsibilities (id) ON DELETE RESTRICT,
  -- The last COMPLETE read. A failed or partial read never replaces it.
  snapshot jsonb,
  digest text,
  snapshot_at timestamptz,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_failure text,
  consecutive_failures integer NOT NULL DEFAULT 0,
  lease_id uuid,
  lease_epoch integer,
  lease_expires_at timestamptz,
  reconcile_needed boolean NOT NULL DEFAULT true
);

CREATE TABLE checks (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  responsibility_id uuid NOT NULL REFERENCES responsibilities (id) ON DELETE RESTRICT,
  occurrence_key text NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('schedule', 'manual', 'reconcile', 'accept', 'resume')),
  epoch integer NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  outcome text NOT NULL CHECK (outcome IN ('running', 'unchanged', 'changed', 'failed', 'discarded', 'budget')),
  detail jsonb,
  UNIQUE (responsibility_id, occurrence_key)
);
CREATE INDEX checks_recent ON checks (responsibility_id, started_at DESC);

CREATE TABLE review_items (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  responsibility_id uuid NOT NULL REFERENCES responsibilities (id) ON DELETE RESTRICT,
  automation_id uuid REFERENCES automations (id) ON DELETE RESTRICT,
  occurrence_key text NOT NULL,
  change_kind text NOT NULL CHECK (change_kind IN ('lead_due', 'draft_waiting', 'call_booked', 'source_stale')),
  subject_key text NOT NULL,
  title text NOT NULL,
  detail jsonb NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]',
  notify text NOT NULL CHECK (notify IN ('decision', 'briefing')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed', 'superseded')),
  resolution text,
  follow_up jsonb,
  briefing_id uuid,
  created_at timestamptz NOT NULL,
  resolved_at timestamptz,
  read_at timestamptz,
  read_device text,
  UNIQUE (responsibility_id, occurrence_key)
);
CREATE INDEX review_items_open ON review_items (responsibility_id, subject_key) WHERE status = 'open';
CREATE INDEX review_items_recent ON review_items (responsibility_id, created_at DESC);

CREATE TABLE briefings (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  responsibility_id uuid NOT NULL REFERENCES responsibilities (id) ON DELETE RESTRICT,
  period_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('first', 'scheduled', 'manual')),
  summary jsonb NOT NULL,
  item_ids uuid[] NOT NULL DEFAULT '{}',
  quiet boolean NOT NULL,
  created_at timestamptz NOT NULL,
  read_at timestamptz,
  UNIQUE (responsibility_id, period_key)
);
CREATE INDEX briefings_recent ON briefings (responsibility_id, created_at DESC);

-- A notification decision is stored by event and device, so replay or reorder cannot alert twice.
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  event_key text NOT NULL,
  device text NOT NULL DEFAULT '*',
  class text NOT NULL CHECK (class IN ('requested', 'decision', 'routine')),
  responsibility_id uuid REFERENCES responsibilities (id) ON DELETE RESTRICT,
  automation_id uuid REFERENCES automations (id) ON DELETE RESTRICT,
  review_item_ids uuid[] NOT NULL DEFAULT '{}',
  briefing_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sending', 'sent', 'suppressed', 'failed', 'undeliverable')),
  reason text,
  earliest_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  claimed_at timestamptz,
  decided_at timestamptz,
  delivered_devices integer,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (event_key, device)
);
CREATE INDEX notifications_due ON notifications (earliest_at) WHERE status = 'pending';

CREATE TABLE budget_usage (
  scope text NOT NULL,
  metric text NOT NULL,
  window_key text NOT NULL,
  used integer NOT NULL,
  PRIMARY KEY (scope, metric, window_key)
);

CREATE TABLE notification_prefs (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  prefs jsonb NOT NULL,
  updated_at timestamptz NOT NULL
);
