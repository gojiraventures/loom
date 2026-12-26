-- 018: the second watcher (Mike, 26 Dec: "Email me the same hour ... if the check itself stops running").
-- The Vercel cron (/api/cron/release-watch, at :05) and this pg_cron job (at :35) each run the same
-- check every hour and each alerts when the other has not run for 75 minutes. This one sends its
-- email straight to Resend through pg_net, so it still works when the site is down.
--
-- Needs, once, by Mike in the Supabase dashboard (Project Settings → Vault → Add secret), so the key
-- never passes through chat or a file: name  resend_api_key  value  the same Resend key Vercel uses.
-- Until it is there, this watcher still runs and records its heartbeat, and its result says it could not email.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.release_watch_cron() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare t jsonb; key text; body text := ''; subject text; r jsonb;
begin
  t := public.release_watch_tick('pg_cron');
  if jsonb_array_length(t -> 'mismatches') = 0 and jsonb_array_length(t -> 'lock_changes') = 0 and jsonb_array_length(t -> 'stale') = 0 then
    return t;
  end if;
  subject := case
    when exists (select 1 from jsonb_array_elements(t -> 'mismatches') m where m ->> 'dossier_id' is not null) then 'Unraveled Truth alert: live pages changed without your approval'
    when jsonb_array_length(t -> 'mismatches') > 0 then 'Unraveled Truth alert: the release log was altered'
    when jsonb_array_length(t -> 'lock_changes') > 0 then 'Unraveled Truth alert: the release lock was changed'
    else 'Unraveled Truth alert: the release check has stopped running' end;
  for r in select * from jsonb_array_elements(t -> 'mismatches') loop
    body := body || format(E'- %s: %s.\n', r ->> 'title', r ->> 'problem');
  end loop;
  for r in select * from jsonb_array_elements(t -> 'lock_changes') loop
    body := body || format(E'- Lock changed %s: %s on %s (database user %s).\n', r ->> 'at', r -> 'details' ->> 'command', r -> 'details' ->> 'object', r ->> 'actor');
  end loop;
  for r in select * from jsonb_array_elements(t -> 'stale') loop
    body := body || format(E'- The %s watcher has not run since %s.\n', r ->> 'source', coalesce(r ->> 'last_at', 'it was installed'));
  end loop;
  body := body || E'\nSent by the database''s own hourly check (pg_cron), which runs even when the site is down.\nChecked ' || now()::text || '.';
  select decrypted_secret into key from vault.decrypted_secrets where name = 'resend_api_key';
  if key is null then
    update public.watch_heartbeats set details = details || '{"email": "no resend_api_key in Vault: could not email"}' where source = 'pg_cron';
    return t || '{"email": "missing key"}';
  end if;
  perform net.http_post(
    url := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || key, 'Content-Type', 'application/json'),
    body := jsonb_build_object('from', 'UnraveledTruth <team@research.unraveledtruth.com>', 'to', 'mikeburnsinnovate@gmail.com', 'subject', subject, 'text', body));
  return t || '{"email": "sent"}';
end $$;
revoke all on function public.release_watch_cron() from public, anon, authenticated, service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'release-watch';
select cron.schedule('release-watch', '35 * * * *', 'select public.release_watch_cron()');

-- Last: this file's own setup is not news to either watcher.
update public.watch_heartbeats set details = jsonb_set(details, '{log_id}', to_jsonb((select max(id) from public.release_log)));
