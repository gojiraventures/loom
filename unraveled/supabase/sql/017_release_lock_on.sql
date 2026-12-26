-- Puts the release lock back on after 017_release_lock_off.sql. Logged. Anything changed while it
-- was off still shows as "does not match what you approved" until it is released or undone.
begin;
alter table public.topic_dossiers      enable trigger release_lock;
alter table public.report_reader_plans enable trigger release_lock;
alter table public.people              enable trigger release_lock;
alter table public.institutions        enable trigger release_lock;
alter table public.people_topics       enable trigger release_lock;
alter table public.institution_topics  enable trigger release_lock;
insert into public.release_log (action, details) values ('lock_on', jsonb_build_object('how', '017_release_lock_on.sql'));
commit;
