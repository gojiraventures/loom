-- Async job tracking for Muse-triggered social generation.
--
-- POST /api/muse/generate now returns 202 + a job id immediately and runs the
-- generation in the background (next/server after()). Muse polls
-- GET /api/muse/generate?job_id=... for status. This table holds that state,
-- plus an idempotency key so a retried request can never double-spend.

create table if not exists social_generation_jobs (
  id               uuid primary key default gen_random_uuid(),
  topic            text not null,
  status           text not null default 'queued'
                     check (status in ('queued', 'running', 'done', 'failed')),
  idempotency_key  text,
  result           jsonb,
  error            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- Find an in-flight job for a topic (concurrent double-spend guard).
create index if not exists social_generation_jobs_topic_status_idx
  on social_generation_jobs (topic, status);

create index if not exists social_generation_jobs_created_idx
  on social_generation_jobs (created_at desc);

-- One job per idempotency key: a retry with the same key returns the first job.
create unique index if not exists social_generation_jobs_idem_idx
  on social_generation_jobs (idempotency_key)
  where idempotency_key is not null;

-- Server-only table: all access is via the service-role key in API routes.
-- RLS on with no policies = no anon/auth access (matches the other job tables).
alter table social_generation_jobs enable row level security;
