-- Removes the release gate (017) completely: the lock, the approval functions, the hourly check's
-- function and the event trigger. Keeps every table (the release log, candidates, gate runs,
-- approvals, sign-offs, removed claims) as a record. Live reports keep exactly what they show now.
-- For a quick stop without removing anything, use 017_release_lock_off.sql instead.
begin;
insert into public.release_log (action, details) values ('lock_off', jsonb_build_object('how', 'full rollback: 017_release_gate_rollback.sql'));
drop event trigger if exists release_lock_ddl;
drop trigger if exists release_lock on public.topic_dossiers;
drop trigger if exists release_lock on public.report_reader_plans;
drop trigger if exists release_lock on public.people;
drop trigger if exists release_lock on public.institutions;
drop trigger if exists release_lock on public.people_topics;
drop trigger if exists release_lock on public.institution_topics;
drop function if exists public.release_one(uuid, text), public.release_batch(uuid[], text), public.decide_signoff(uuid, text, text),
  public.take_down_report(uuid, text), public.hide_section(uuid, text, text), public.undo_release(uuid),
  public.release_watch_tick(), public.release_watch(), public.live_version(uuid), public.candidate_is_current(uuid),
  public.enforce_release_lock_dossier(), public.enforce_release_lock_plan(), public.enforce_release_lock_entity(), public.enforce_release_lock_link(),
  public.log_lock_change(), public.card_shown(text, uuid), public.carry_unapproved(uuid, boolean), public.approved_fingerprint(uuid);
commit;
