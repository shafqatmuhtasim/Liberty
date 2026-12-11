-- Library: outputs with one identity, append-only revisions, and bounded durable files.
-- Written only through engine/src/artifacts; no role but the owner can touch these tables, and liber_ro sees none of them.

CREATE TABLE artifacts (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('document', 'table', 'sheet', 'slides', 'chart', 'prototype')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  space_id uuid,
  stream jsonb NOT NULL,
  head_rev integer NOT NULL DEFAULT 1 CHECK (head_rev >= 1),
  lifecycle text NOT NULL DEFAULT 'live' CHECK (lifecycle IN ('live', 'archived')),
  needs_review boolean NOT NULL DEFAULT false,
  origin text NOT NULL CHECK (origin IN ('job', 'user', 'liber', 'import')),
  job_id text,
  -- The join of every writer's label: `external` is absorbing, so an output made from web text stays marked.
  label text NOT NULL CHECK (label IN ('user', 'assistant', 'external', 'os')),
  search_text text NOT NULL DEFAULT '',
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('simple', title || ' ' || search_text)) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX artifacts_space ON artifacts (space_id, updated_at DESC);
CREATE INDEX artifacts_recent ON artifacts (lifecycle, updated_at DESC, id);
CREATE INDEX artifacts_tsv ON artifacts USING gin (tsv);

CREATE TABLE artifact_revisions (
  artifact_id uuid NOT NULL REFERENCES artifacts (id) ON DELETE CASCADE,
  rev integer NOT NULL CHECK (rev >= 1),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (octet_length(body) <= 1048576 AND position(chr(1) IN body) >= 0),
  -- sha256 over title, kind and body, so a restored database can prove every revision came back intact.
  checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  author text NOT NULL CHECK (author IN ('user', 'assistant', 'os')),
  label text NOT NULL CHECK (label IN ('user', 'assistant', 'external', 'os')),
  parent_rev integer,
  restored_from integer,
  revision_key text,
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  stream jsonb NOT NULL,
  sources jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (artifact_id, rev),
  UNIQUE (artifact_id, revision_key)
);

-- Every conversation an output has appeared in, so Library can filter by thread and a link works from any of them.
CREATE TABLE artifact_streams (
  artifact_id uuid NOT NULL REFERENCES artifacts (id) ON DELETE CASCADE,
  stream_key text NOT NULL,
  stream jsonb NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (artifact_id, stream_key)
);
CREATE INDEX artifact_streams_key ON artifact_streams (stream_key);

-- Contentless: an id that was deleted is never recreated by a replayed job.
CREATE TABLE artifact_tombstones (
  id uuid PRIMARY KEY,
  deleted_at timestamptz NOT NULL DEFAULT now()
);

-- Durable files live in the database, so one backup and one restore carry them with their metadata.
CREATE TABLE artifact_files (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  artifact_id uuid REFERENCES artifacts (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('attachment', 'scratch')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  mime text NOT NULL CHECK (char_length(mime) BETWEEN 1 AND 100),
  size integer NOT NULL CHECK (size BETWEEN 0 AND 5242880),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  data bytea NOT NULL CHECK (octet_length(data) = size),
  approved_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Kept files were approved by the owner and never expire; scratch files are disposable and always expire.
  CHECK ((role = 'attachment' AND approved_at IS NOT NULL AND expires_at IS NULL) OR (role = 'scratch' AND expires_at IS NOT NULL AND approved_at IS NULL))
);
CREATE INDEX artifact_files_owner ON artifact_files (artifact_id);
CREATE INDEX artifact_files_expiry ON artifact_files (expires_at) WHERE expires_at IS NOT NULL;

-- Outputs take part in forget(): they hang off the same roots as items.
ALTER TABLE derives DROP CONSTRAINT derives_child_kind_check;
ALTER TABLE derives ADD CONSTRAINT derives_child_kind_check CHECK (child_kind IN ('item', 'proposal', 'ledger', 'artifact'));
