-- 015: What readers see of a published report.
--
-- One approved plan per report: hides and verified repairs that the page applies
-- on top of the stored report. The stored report is never changed, so the
-- content freeze stays on and this table is not frozen.
-- Rows are written only by an approved, backed-up content file after the gate.
-- Only the service role (the site's server) can read or write; readers never
-- query this table directly.
--
-- Undo a plan:   delete from public.report_reader_plans where dossier_id = '<id>';
-- Undo the table: drop table public.report_reader_plans;  (the page then shows stored reports)

create table if not exists public.report_reader_plans (
  dossier_id uuid primary key references public.topic_dossiers(id) on delete cascade,
  plan jsonb not null,
  approved_by text not null,
  approved_at timestamptz not null default now(),
  gate_run text not null,
  note text
);
alter table public.report_reader_plans enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.report_reader_plans from anon, authenticated;
    grant select, insert, update, delete on public.report_reader_plans to service_role;
  end if;
end $$;
