-- Owner-bound decisions for external actions. Deliberately separate from `outbox` and `proposals`:
-- nothing here reads, drains, or reinterprets pre-existing outbox rows.
-- Every write goes through engine mutate(), which serialises writers on state_clock.

CREATE TABLE decisions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  -- The proposer's idempotency key. Same key + same content replays; same key + different content conflicts.
  request_id text NOT NULL UNIQUE,
  request_hash text NOT NULL,
  account text NOT NULL,
  provider text NOT NULL,
  operation text NOT NULL,
  target_kind text NOT NULL,
  target_id text NOT NULL,
  target_revision text,
  payload jsonb NOT NULL,
  -- sha256 over account, operation, target (with revision), expiry and payload. An approval names this hash.
  payload_hash text NOT NULL,
  revision int NOT NULL DEFAULT 1,
  -- Stable across retries of one payload so a provider that supports idempotency returns the first result.
  operation_key text NOT NULL,
  risk text NOT NULL CHECK (risk IN ('standard', 'fresh')),
  origin jsonb NOT NULL,
  taint text NOT NULL CHECK (taint IN ('clean', 'tainted')),
  reason text NOT NULL DEFAULT '',
  evidence jsonb NOT NULL DEFAULT '[]',
  preview jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'expired', 'stale', 'cancelled')),
  -- { kind: 'once', by } | { kind: 'grant', grantId }
  approval jsonb,
  approved_at timestamptz,
  effect text NOT NULL DEFAULT 'none' CHECK (effect IN
    ('none', 'in_flight', 'applied', 'existing', 'awaiting_review', 'provider_pending', 'uncertain', 'not_applied', 'failed')),
  attempt int NOT NULL DEFAULT 0,
  lease_token uuid,
  lease_until timestamptz,
  receipt jsonb,
  failure jsonb,
  -- What a human did to the remote record, as observed by readback. Never written by dispatch.
  remote_stage text CHECK (remote_stage IN ('awaiting_review', 'approved', 'sent', 'rejected', 'withdrawn', 'unknown')),
  check_count int NOT NULL DEFAULT 0,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  decided_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- An effect can only follow an approval.
  CONSTRAINT decisions_effect_needs_approval CHECK (effect = 'none' OR status = 'approved'),
  CONSTRAINT decisions_approved_has_approval CHECK (status <> 'approved' OR approval IS NOT NULL),
  -- A fresh-only decision (money, destructive delete, permission change) is never approved by a standing grant.
  CONSTRAINT decisions_fresh_is_human CHECK (risk = 'standard' OR approval IS NULL OR approval ->> 'kind' = 'once')
);
CREATE INDEX decisions_status ON decisions (status, created_at DESC);
CREATE INDEX decisions_effect ON decisions (effect) WHERE effect IN ('in_flight', 'uncertain', 'awaiting_review', 'provider_pending');

CREATE TABLE decision_events (
  id bigserial PRIMARY KEY,
  decision_id uuid NOT NULL REFERENCES decisions (id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL,
  actor text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX decision_events_decision ON decision_events (decision_id, id);

-- Revocable standing permission. Only the owner port writes here; a model, page or skill has no path to it.
CREATE TABLE decision_grants (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  account text NOT NULL,
  provider text NOT NULL,
  operation text NOT NULL,
  -- { targets: string[] | null, recipients: string[] | null }
  scope jsonb NOT NULL,
  risk text NOT NULL DEFAULT 'standard' CHECK (risk = 'standard'),
  max_uses int CHECK (max_uses IS NULL OR max_uses > 0),
  note text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by text
);
CREATE INDEX decision_grants_active ON decision_grants (account, operation) WHERE revoked_at IS NULL;

CREATE TABLE decision_grant_uses (
  grant_id uuid NOT NULL REFERENCES decision_grants (id) ON DELETE CASCADE,
  decision_id uuid NOT NULL REFERENCES decisions (id) ON DELETE CASCADE,
  used_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (grant_id, decision_id)
);
