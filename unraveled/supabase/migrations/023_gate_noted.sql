-- R130 3 (Mike chose R130, 31 Dec): faults the checker found that would not mislead a reader about anything that
-- matters are recorded with the gate run, not counted as new failures. Shown on the release screen; they don't block.
-- Not applied: it goes in only with Mike's go, together with the release screen that shows it.
alter table public.gate_runs add column if not exists noted jsonb not null default '[]'::jsonb;
