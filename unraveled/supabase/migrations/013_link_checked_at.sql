-- Rotation cursor for the citation link-health cron (/api/cron/citation-health).
-- Each run checks the published articles least-recently link-checked, records
-- genuinely-dead (404/410) citation URLs as editorial_review flags, and stamps
-- link_checked_at so the rotation moves on. Applied to prod 2026-12-23.

alter table topic_dossiers add column if not exists link_checked_at timestamptz;
create index if not exists topic_dossiers_link_checked_idx
  on topic_dossiers (link_checked_at nulls first) where published;
