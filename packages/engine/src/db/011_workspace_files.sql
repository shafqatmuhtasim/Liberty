-- Tracks files written inside persistent per-Space exec workspaces so tainted external bytes
-- cannot wash clean across turns without owner review.
CREATE TABLE IF NOT EXISTS workspace_files (
  space_scope  text NOT NULL,
  rel_path     text NOT NULL,
  sha256       text NOT NULL,
  label        text NOT NULL CHECK (label IN ('user', 'assistant', 'external', 'os')),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_scope, rel_path)
);
