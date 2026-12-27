-- A fresh two-step code for every release (approved by Mike, 27 Dec). Two-step login confirmed earlier
-- in the session is no longer enough: each release (and each undo, which also puts words on a live page)
-- needs a code entered in the last 5 minutes, and each code can be used for one release only. Several
-- log rows written by the same release (a card shared with other reports) count as one use.
create table if not exists public.gate_code_uses (
  code_at bigint primary key,           -- when the code was entered (the login's two-step timestamp)
  txid bigint not null,
  action text not null,
  used_at timestamptz not null default now()
);
alter table public.gate_code_uses enable row level security;
revoke all on public.gate_code_uses from anon, authenticated, service_role;

create or replace function public.gate_fresh_code() returns trigger
language plpgsql security definer set search_path = public as $$
declare c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb; t bigint; u public.gate_code_uses;
begin
  if new.action not in ('release', 'undo_release') or new.actor_email is null then return new; end if;
  select max((a ->> 'timestamp')::bigint) into t from jsonb_array_elements(coalesce(c -> 'amr', '[]'::jsonb)) a where a ->> 'method' = 'totp';
  if t is null or t < extract(epoch from now())::bigint - 300 then
    raise exception using errcode = 'UT005', message = 'Enter a fresh two-step code for each release: no code was entered in the last 5 minutes. Nothing was changed.';
  end if;
  select * into u from public.gate_code_uses where code_at = t;
  if found and u.txid <> txid_current() then
    raise exception using errcode = 'UT005', message = 'That two-step code was already used for another release. Enter a new code. Nothing was changed.';
  end if;
  if not found then insert into public.gate_code_uses (code_at, txid, action) values (t, txid_current(), new.action); end if;
  return new;
end $$;

drop trigger if exists release_log_fresh_code on public.release_log;
create trigger release_log_fresh_code before insert on public.release_log for each row execute function public.gate_fresh_code();
