-- EMERGENCY OFF SWITCH for the release lock (017). Use only if the lock breaks the site.
-- Switches off the six lock triggers in one step. Nothing else changes: no data, no plans, no log
-- entries are touched, and approvals, take-downs and the hourly check keep working.
-- It is logged twice (a lock_off entry, and the event trigger's record of each ALTER), and the hourly
-- check emails Mike "the release lock is OFF" every hour until 017_release_lock_on.sql is run.
begin;
insert into public.release_log (action, details) values ('lock_off', jsonb_build_object('how', 'emergency off switch: 017_release_lock_off.sql'));
alter table public.topic_dossiers      disable trigger release_lock;
alter table public.report_reader_plans disable trigger release_lock;
alter table public.people              disable trigger release_lock;
alter table public.institutions        disable trigger release_lock;
alter table public.people_topics       disable trigger release_lock;
alter table public.institution_topics  disable trigger release_lock;
commit;
