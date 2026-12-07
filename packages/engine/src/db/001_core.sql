-- Liberty core schema. Every write goes through engine mutate(): BEGIN; SELECT .. FROM state_clock FOR UPDATE; ...
-- Lineage FKs are ON DELETE RESTRICT so a writer that bypassed forget() still fails.

CREATE TABLE state_clock (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  version bigint NOT NULL DEFAULT 0,
  feed_floor bigint NOT NULL DEFAULT 0,
  suppression_key bytea NOT NULL
);

CREATE TABLE change_feed (
  version bigint NOT NULL,
  entity text NOT NULL CHECK (entity IN ('item', 'card', 'proposal', 'receipt', 'ledger')),
  entity_id text NOT NULL,
  op text NOT NULL CHECK (op IN ('upsert', 'purge')),
  PRIMARY KEY (version, entity, entity_id)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  stream_key text NOT NULL,
  stream jsonb NOT NULL,
  taint text NOT NULL DEFAULT 'clean' CHECK (taint IN ('clean', 'tainted')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  cut_at timestamptz
);
CREATE INDEX sessions_open ON sessions (stream_key, started_at DESC) WHERE ended_at IS NULL AND cut_at IS NULL;

CREATE TABLE mirror_cards (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  source text NOT NULL,
  external_id text NOT NULL,
  revision text NOT NULL,
  route_key text NOT NULL,
  space_id uuid,
  sender text NOT NULL,
  subject text NOT NULL,
  summary text,
  urgency text NOT NULL CHECK (urgency IN ('now', 'soon', 'fyi')),
  rule text,
  event jsonb,
  ref text NOT NULL,
  UNIQUE (source, external_id)
);

CREATE TABLE mirror_raw (
  card_id uuid PRIMARY KEY REFERENCES mirror_cards (id) ON DELETE RESTRICT,
  raw text NOT NULL,
  expires_at timestamptz NOT NULL
);

-- Opaque HMAC(source, external_id): a forgotten card never re-imports, and the key reveals nothing.
CREATE TABLE mirror_suppressions (
  opaque_key text PRIMARY KEY,
  suppressed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE connector_state (
  connector text PRIMARY KEY,
  cursor text,
  config jsonb
);

CREATE TABLE ledger_active (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE RESTRICT,
  stream_key text NOT NULL,
  principal text NOT NULL CHECK (principal IN ('user', 'assistant', 'external', 'os')),
  label text NOT NULL CHECK (label IN ('user', 'assistant', 'external', 'os')),
  at timestamptz NOT NULL DEFAULT now(),
  parts jsonb NOT NULL,
  evidence jsonb NOT NULL DEFAULT '[]',
  interrupted boolean NOT NULL DEFAULT false,
  content text NOT NULL,
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED
);
CREATE INDEX ledger_tsv ON ledger_active USING gin (tsv);
CREATE INDEX ledger_stream ON ledger_active (stream_key, at DESC, id DESC);
CREATE INDEX ledger_session ON ledger_active (session_id);

-- Contentless: no text, no hashes of text.
CREATE TABLE ledger_tombstone (
  id uuid PRIMARY KEY,
  tombstoned_at timestamptz NOT NULL DEFAULT now(),
  reason text NOT NULL CHECK (reason IN ('forget', 'card_forget'))
);

CREATE TABLE turns (
  id uuid PRIMARY KEY,
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE RESTRICT,
  user_ledger_id uuid REFERENCES ledger_active (id) ON DELETE SET NULL,
  cause jsonb NOT NULL,
  reply_ledger_id uuid REFERENCES ledger_active (id) ON DELETE SET NULL,
  finished boolean NOT NULL DEFAULT false
);

CREATE TABLE session_reads (
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE RESTRICT,
  ledger_id uuid NOT NULL REFERENCES ledger_active (id) ON DELETE RESTRICT,
  PRIMARY KEY (session_id, ledger_id)
);
CREATE INDEX session_reads_ledger ON session_reads (ledger_id);

CREATE TABLE items (
  id uuid PRIMARY KEY,
  kind text NOT NULL,
  space_id uuid,
  version bigint NOT NULL DEFAULT 1,
  lifecycle text NOT NULL DEFAULT 'live' CHECK (lifecycle IN ('live', 'archived')),
  fields jsonb NOT NULL,
  body text NOT NULL DEFAULT '',
  labels jsonb NOT NULL DEFAULT '{}',
  needs_review boolean NOT NULL DEFAULT false
);
CREATE INDEX items_kind ON items (kind, space_id);

CREATE TABLE command_log (
  command_id uuid PRIMARY KEY,
  actor text NOT NULL CHECK (actor IN ('user', 'assistant', 'external', 'os')),
  undoes uuid REFERENCES command_log (command_id) ON DELETE RESTRICT,
  at_version bigint NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  undo_state text NOT NULL DEFAULT 'available' CHECK (undo_state IN ('available', 'undone', 'scrubbed')),
  -- [{ itemId, kind, op, keys, before, after, undone }]; before/after are nulled by forget().
  entries jsonb NOT NULL
);
CREATE INDEX command_log_items ON command_log USING gin (entries jsonb_path_ops);

CREATE TABLE proposals (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  command_id uuid NOT NULL UNIQUE,
  turn_id uuid,
  session_id uuid REFERENCES sessions (id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (reason IN ('tainted', 'hedged', 'remember', 'conflict')),
  writer_label text NOT NULL CHECK (writer_label IN ('user', 'assistant', 'external')),
  ops jsonb NOT NULL,
  preview jsonb NOT NULL,
  sources jsonb NOT NULL,
  stream jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  resurfaced boolean NOT NULL DEFAULT false,
  decided jsonb
);
-- memory.md §3: at most one "Remember this?" chip per turn.
CREATE UNIQUE INDEX proposals_one_remember_per_turn ON proposals (turn_id) WHERE reason = 'remember';

-- Root-flattened lineage. One root per row; exactly one of the two root columns is set.
CREATE TABLE derives (
  child_kind text NOT NULL CHECK (child_kind IN ('item', 'proposal', 'ledger')),
  child_id uuid NOT NULL,
  root_ledger_id uuid REFERENCES ledger_active (id) ON DELETE RESTRICT,
  root_card_id uuid REFERENCES mirror_cards (id) ON DELETE RESTRICT,
  CHECK ((root_ledger_id IS NULL) <> (root_card_id IS NULL))
);
CREATE UNIQUE INDEX derives_ledger_edge ON derives (child_kind, child_id, root_ledger_id) WHERE root_ledger_id IS NOT NULL;
CREATE UNIQUE INDEX derives_card_edge ON derives (child_kind, child_id, root_card_id) WHERE root_card_id IS NOT NULL;
CREATE INDEX derives_root_ledger ON derives (root_ledger_id);
CREATE INDEX derives_root_card ON derives (root_card_id);

-- Privileged state: deliberately NOT items, so no ChangeSet can reach it.
CREATE TABLE policy (key text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE triggers (id text PRIMARY KEY, spec jsonb NOT NULL);
CREATE TABLE trigger_fire (
  trigger_id text NOT NULL,
  occurrence_key text NOT NULL,
  fired_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (trigger_id, occurrence_key)
);
CREATE TABLE outbox (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  connector text NOT NULL,
  reply_to uuid,
  text text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE lockdown_relay (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  edits jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);

-- Telemetry and replicas.
CREATE TABLE day_aggregates (
  device text NOT NULL,
  day date NOT NULL,
  seconds jsonb NOT NULL,
  PRIMARY KEY (device, day)
);
CREATE TABLE lockdown_replica (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  status jsonb NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
