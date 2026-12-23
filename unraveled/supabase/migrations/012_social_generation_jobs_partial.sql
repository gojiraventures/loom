-- Add a 'partial' status to social_generation_jobs.
--
-- When a per-platform generation leg (e.g. Instagram) fails even after a retry,
-- the job is marked 'partial' instead of 'done' so Muse reruns rather than
-- accepting an incomplete pack (a pack with zero Instagram is unusable for
-- launch). The good drafts are still saved. Applied to prod 2026-12-23.

alter table social_generation_jobs drop constraint if exists social_generation_jobs_status_check;
alter table social_generation_jobs add constraint social_generation_jobs_status_check
  check (status in ('queued', 'running', 'done', 'failed', 'partial'));
