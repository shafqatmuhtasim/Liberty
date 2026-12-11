-- Thread registry and the state around it. Additive: no existing table loses a column or a row, and every history keeps its ids.
--
-- A thread row is keyed by the stream key the sessions and ledger already use (`companion`, `space:<id>`, `thread:<id>`),
-- so Main chat, every Space stream and every thread that existed before this migration is registered in place.
-- A row holds no message text. Titles are only ever what the owner typed.

-- The feed names its entity kinds. A closed list here would need a new migration for every kind that follows, so this
-- keeps the shape check and drops the list. (A later migration that re-adds a fixed list must include 'thread'.)
ALTER TABLE change_feed DROP CONSTRAINT IF EXISTS change_feed_entity_check;
ALTER TABLE change_feed ADD CONSTRAINT change_feed_entity_check CHECK (entity ~ '^[a-z][a-z_]*$');

CREATE TABLE threads (
  stream_key text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('main', 'space', 'thread')),
  space_id uuid,
  title text,
  pinned boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  origin text NOT NULL DEFAULT 'new' CHECK (origin IN ('new', 'split', 'branch', 'saved')),
  parent_key text,
  -- The message a split or branch came from. Forgetting it clears the link, never the thread.
  origin_ledger_id uuid REFERENCES ledger_active (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX threads_space ON threads (space_id);

-- Register what already exists. A thread stream's Space is on the stream value its sessions were opened with.
INSERT INTO threads (stream_key, kind, space_id, created_at)
SELECT s.stream_key,
       CASE WHEN s.stream_key = 'companion' THEN 'main' WHEN s.stream_key LIKE 'space:%' THEN 'space' ELSE 'thread' END,
       CASE WHEN s.stream_key LIKE 'space:%' THEN substr(s.stream_key, 7)::uuid
            ELSE NULLIF((array_agg(s.stream ORDER BY s.started_at DESC))[1] ->> 'spaceId', '')::uuid END,
       min(s.started_at)
FROM sessions s
WHERE s.stream_key = 'companion' OR s.stream_key LIKE 'space:%' OR s.stream_key LIKE 'thread:%'
GROUP BY s.stream_key
ON CONFLICT (stream_key) DO NOTHING;
INSERT INTO threads (stream_key, kind) VALUES ('companion', 'main') ON CONFLICT (stream_key) DO NOTHING;

-- What each device has read. A device with no row for a thread counts only what arrived after it first appeared,
-- so an upgrade does not turn old history into unread messages.
CREATE TABLE thread_reads (
  stream_key text NOT NULL,
  device text NOT NULL,
  read_through timestamptz NOT NULL,
  PRIMARY KEY (stream_key, device)
);
CREATE TABLE thread_devices (
  device text PRIMARY KEY,
  first_seen timestamptz NOT NULL DEFAULT now()
);

-- Plan mode: a turn says whether it may change anything, and Start runs once per plan.
ALTER TABLE turns ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'chat' CHECK (mode IN ('chat', 'plan'));
CREATE TABLE plan_starts (
  anchor_ledger_id uuid PRIMARY KEY REFERENCES ledger_active (id) ON DELETE CASCADE,
  stream_key text NOT NULL,
  turn_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now()
);

-- Decisions the owner saved from chosen messages. The text is the owner's own wording. Each one is rooted in the
-- messages it came from (RESTRICT, like every lineage edge), and forget() deletes it with them.
CREATE TABLE thread_decisions (
  id uuid PRIMARY KEY,
  stream_key text NOT NULL,
  space_id uuid,
  title text NOT NULL,
  body text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || body)) STORED
);
CREATE INDEX thread_decisions_tsv ON thread_decisions USING gin (tsv);
CREATE TABLE thread_decision_sources (
  decision_id uuid NOT NULL REFERENCES thread_decisions (id) ON DELETE CASCADE,
  ledger_id uuid NOT NULL REFERENCES ledger_active (id) ON DELETE RESTRICT,
  PRIMARY KEY (decision_id, ledger_id)
);
CREATE INDEX thread_decision_sources_ledger ON thread_decision_sources (ledger_id);
