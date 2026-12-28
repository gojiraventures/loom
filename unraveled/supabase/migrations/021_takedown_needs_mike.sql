-- 021: nothing automatic can take a live report offline (Mike, 28 Dec 2026).
-- Before: the release lock let any writer unpublish a live report and only logged it, so a job, a script,
-- Muse or the old quality check (all on the service key) could take a report down without Mike.
-- Now: a live report goes offline only through take_down_report, which needs Mike's own logged-in account.
-- It marks its own transaction the way release_one does (release_in_progress, which no API role can write),
-- so a job cannot fake it, not even by setting Mike's login claims itself. Re-runnable.

create or replace function public.take_down_report(dossier uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare who text := public.gate_admin_any(); was_live boolean;
begin
  if who is null then raise exception using errcode = 'UT004', message = 'Only Mike''s logged-in account can take a report down here.'; end if;
  select published into was_live from public.topic_dossiers where id = dossier;
  insert into public.release_in_progress values (txid_current()) on conflict do nothing;
  update public.topic_dossiers set published = false where id = dossier;
  delete from public.release_in_progress where txid = txid_current();
  if coalesce(was_live, false) then
    insert into public.release_log (action, dossier_id, fingerprint, actor_email, details)
    values ('take_down', dossier, null, who, jsonb_build_object('how', 'unpublished', 'reason', nullif(reason, '')));
  end if;
end $$;

create or replace function public.enforce_release_lock_dossier() returns trigger
language plpgsql security definer set search_path = public as $$
declare was_live boolean := false; now_live boolean := false; label text;
begin
  if public.releasing() then if TG_OP = 'DELETE' then return old; end if; return new; end if;
  if TG_OP in ('UPDATE', 'DELETE') then was_live := coalesce(old.published, false); end if;
  if TG_OP in ('INSERT', 'UPDATE') then now_live := coalesce(new.published, false); end if;
  label := coalesce(case when TG_OP = 'INSERT' then new.title else old.title end, case when TG_OP = 'INSERT' then new.topic else old.topic end, 'report');
  if TG_OP = 'DELETE' then
    if was_live then perform public.lock_refuse('deleting a published report', label); end if;
    return old;
  end if;
  if now_live and not was_live then perform public.lock_refuse('publishing', label); end if;
  if was_live and now_live and public.reader_columns(old) is distinct from public.reader_columns(new) then
    perform public.lock_refuse('changing the text', label);
  end if;
  if was_live and not now_live then
    raise exception using errcode = 'UT003',
      message = format('Taking "%s" offline is refused: only Mike can take a live report down, from his own account (Releases page, Take down).', label);
  end if;
  return new;
end $$;

-- Permissions are unchanged: create or replace keeps 017's grants (only Mike's login reaches take_down_report).
