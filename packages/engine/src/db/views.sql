-- The only relations role liber_ro can see. Re-applied on every migrate, so it is the source of truth.
-- Views run with their owner's rights; liber_ro holds SELECT on these views and nothing else.
-- Every external-labelled value is NULL here, so sql() can never surface attacker text.

CREATE SCHEMA IF NOT EXISTS vfs;

CREATE OR REPLACE VIEW vfs.items AS
SELECT
  i.id,
  i.kind,
  i.space_id,
  i.version,
  i.lifecycle,
  i.needs_review,
  COALESCE(
    (SELECT jsonb_object_agg(e.key, CASE WHEN i.labels ->> e.key = 'external' THEN 'null'::jsonb ELSE e.value END)
     FROM jsonb_each(i.fields) AS e),
    '{}'::jsonb
  ) AS fields,
  CASE WHEN i.labels ->> 'body' = 'external' THEN NULL ELSE i.body END AS body
FROM public.items AS i;

CREATE OR REPLACE VIEW vfs.diary AS
SELECT
  l.id,
  l.session_id,
  l.stream_key,
  l.principal,
  l.label,
  l.at,
  l.interrupted,
  CASE WHEN l.label = 'external' THEN NULL ELSE l.content END AS content
FROM public.ledger_active AS l;

CREATE OR REPLACE VIEW vfs.cards AS
SELECT c.id, c.source, c.space_id, c.urgency, c.rule, c.event
FROM public.mirror_cards AS c;

CREATE OR REPLACE VIEW vfs.day_aggregates AS
SELECT d.device, d.day, d.seconds
FROM public.day_aggregates AS d;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM liber_ro;
REVOKE ALL ON SCHEMA public FROM liber_ro;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA vfs TO liber_ro;
GRANT SELECT ON vfs.items, vfs.diary, vfs.cards, vfs.day_aggregates TO liber_ro;
-- Scoped to this database: role-wide settings are cluster state that sibling databases would race on.
DO $$ BEGIN
  EXECUTE format('ALTER ROLE liber_ro IN DATABASE %I SET statement_timeout = %L', current_database(), '2s');
  EXECUTE format('ALTER ROLE liber_ro IN DATABASE %I SET default_transaction_read_only = on', current_database());
END $$;
