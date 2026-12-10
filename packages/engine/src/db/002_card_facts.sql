-- Non-text structural metadata for deterministic live Inbox rule re-scoring.
-- Deliberately excluded from vfs.cards so liber_ro never observes extra columns.
ALTER TABLE mirror_cards ADD COLUMN IF NOT EXISTS facts jsonb;
-- Reset starter cursors once on upgrade so starter connectors re-emit structural facts metadata cleanly.
UPDATE connector_state SET cursor = NULL WHERE cursor = 'starter:1';
