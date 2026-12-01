-- Background "Research + draft" for dossier entities.
-- The research runs server-side after the request returns, so its progress
-- lives on the entity row instead of in the admin's browser tab.

alter table people
  add column if not exists research_state text check (research_state in ('running', 'done', 'failed')),
  add column if not exists research_error text,
  add column if not exists research_started_at timestamptz;

alter table institutions
  add column if not exists research_state text check (research_state in ('running', 'done', 'failed')),
  add column if not exists research_error text,
  add column if not exists research_started_at timestamptz;
