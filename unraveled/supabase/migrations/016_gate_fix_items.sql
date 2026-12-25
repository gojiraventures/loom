-- 016: the fix list (25 Dec, Mike). Every editor or AI repair instruction found pasted into a
-- report is recorded here before it is hidden. An open item blocks the report at the gate
-- until the repair is made and the item is marked fixed with a note.
create table if not exists public.gate_fix_items (
  id bigserial primary key,
  dossier_id uuid not null references public.topic_dossiers(id) on delete cascade,
  field text not null,
  error text not null,
  instruction text,
  status text not null default 'open' check (status in ('open', 'fixed')),
  found_at timestamptz not null default now(),
  fixed_at timestamptz,
  fixed_note text,
  constraint fixed_needs_note check (status = 'open' or (fixed_at is not null and coalesce(fixed_note, '') <> ''))
);
create index if not exists gate_fix_items_open on public.gate_fix_items (dossier_id) where status = 'open';
alter table public.gate_fix_items enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.gate_fix_items from anon, authenticated;
    grant select, insert, update on public.gate_fix_items to service_role;
    grant usage, select on sequence public.gate_fix_items_id_seq to service_role;
  end if;
end $$;
