-- Rehearse the content freeze against the LIVE database, then undo everything.
-- Installs 014 inside a transaction, tries real writes on real rows, prints
-- ALLOWED/BLOCKED for each, and ends with ROLLBACK: nothing is kept.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/sql/014_content_freeze_dry_run.sql
\set QUIET on
begin;
\ir ../migrations/014_content_freeze.sql

create temporary table dry_cases (n serial, expect text, label text, sql text, as_role text, outcome text, reason text);
insert into dry_cases (expect, label, sql, as_role)
select * from (values
  ('BLOCKED', 'Rewrite the intro of a published report',
     format($q$update topic_dossiers set overview_summary = 'x' where topic = %L$q$, (select topic from topic_dossiers where published limit 1)), null),
  ('BLOCKED', 'Change the body of a published report',
     format($q$update topic_dossiers set synthesized_output = synthesized_output || '{"title":"x"}' where topic = %L$q$, (select topic from topic_dossiers where published limit 1)), null),
  ('BLOCKED', 'Auto-fix style edit: change one field inside the report JSON',
     format($q$update topic_dossiers set synthesized_output = jsonb_set(synthesized_output, '{executive_summary}', '"x"') where topic = %L$q$, (select topic from topic_dossiers where published limit 1)), null),
  ('BLOCKED', 'Publish a draft report (bulk-publish style)',
     $q$update topic_dossiers set published = true, published_at = now() where not published$q$, null),
  ('BLOCKED', 'Delete a published report',
     format($q$delete from topic_dossiers where topic = %L$q$, (select topic from topic_dossiers where published limit 1)), null),
  ('BLOCKED', 'Feature/unfeature a published report',
     format($q$update topic_dossiers set featured = not featured where topic = %L$q$, (select topic from topic_dossiers where published limit 1)), null),
  ('BLOCKED', 'Edit a published person bio',
     format($q$update people_cards set short_bio = 'x' where full_name = %L$q$, (select full_name from people_cards where status = 'published' limit 1)), null),
  ('BLOCKED', 'Republish an archived person',
     $q$update people_cards set status = 'published' where status = 'archived'$q$, null),
  ('BLOCKED', 'Edit a published institution',
     format($q$update institution_cards set short_bio = 'x' where name = %L$q$, (select name from institution_cards where status = 'published' limit 1)), null),
  ('BLOCKED', 'Add an image to a published report',
     format($q$insert into topic_images (topic) values (%L)$q$, (select topic from topic_dossiers where published limit 1)), null),
  ('BLOCKED', 'Swap the featured hero on a published report',
     format($q$update topic_images set featured = not featured where topic = %L$q$, (select topic from topic_dossiers where published and exists (select 1 from topic_images i where i.topic = topic_dossiers.topic) limit 1)), null),
  ('BLOCKED', 'App key (service_role) lifts the freeze switch',
     $q$update ops_switches set enabled = false where key = 'content_freeze'$q$, 'service_role'),
  ('ALLOWED', 'Citation-health bookkeeping on a published report',
     $q$update topic_dossiers set link_checked_at = now() where published$q$, null),
  ('ALLOWED', 'QA flags (editorial_review) on a published report',
     $q$update topic_dossiers set editorial_review = coalesce(editorial_review, '{}') where published$q$, null),
  ('ALLOWED', 'Take a report down',
     format($q$update topic_dossiers set published = false, updated_at = now() where topic = %L$q$, (select topic from topic_dossiers where published limit 1)), null),
  ('ALLOWED', 'Take a profile down',
     format($q$update people_cards set status = 'needs_review', updated_at = now() where full_name = %L$q$, (select full_name from people_cards where status = 'published' limit 1)), null),
  ('ALLOWED', 'Edit a draft report',
     $q$update topic_dossiers set summary = summary where not published$q$, null),
  ('ALLOWED', 'Edit draft people',
     $q$update people_cards set short_bio = short_bio where status <> 'published'$q$, null),
  ('ALLOWED', 'App key (service_role) reads the switches',
     $q$select 1 from ops_switches$q$, 'service_role')
) v;

do $$
declare
  c record;
  result text;
  why text;
begin
  for c in select * from dry_cases order by n loop
    begin
      if c.as_role is not null then execute format('set local role %I', c.as_role); end if;
      execute c.sql;
      result := 'ALLOWED'; why := null;
      raise exception using errcode = 'UTZZZ', message = 'undo';
    exception
      when sqlstate 'UTZZZ' then null;  -- undo the allowed write, keep the result
      when others then result := 'BLOCKED'; why := sqlerrm;
    end;
    reset role;
    update dry_cases set outcome = result, reason = why where n = c.n;
  end loop;
end $$;

\pset format aligned
select case when outcome = expect then 'PASS' else 'FAIL' end as check, outcome, label, left(coalesce(reason, ''), 140) as message
from dry_cases order by n;
select count(*) filter (where outcome = expect) as passed, count(*) filter (where outcome <> expect) as failed from dry_cases;

rollback;
\echo 'Rolled back: nothing was changed.'
