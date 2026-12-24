-- 014: Temporary content freeze + operations switches.
--
-- While content_freeze is on, published reports, published profiles (people and
-- institutions) and the images of published reports are read-only for EVERY
-- writer: the app, cron jobs, local scripts, other agents and direct SQL. The
-- only allowed changes to a published row are:
--   * internal bookkeeping columns that readers never see (listed per table), and
--   * taking it down (unpublishing / archiving) without changing anything else.
-- Nothing new can be published.
--
-- The switches live in ops_switches. Only the database owner (psql with the
-- postgres role) can change them; the service-role key used by the app, scripts
-- and agents can read them but not write them.
--
-- Lift the freeze:   update public.ops_switches set enabled = false, changed_at = now() where key = 'content_freeze';
-- Undo completely:   see supabase/sql/014_content_freeze_rollback.sql

create table if not exists public.ops_switches (
  key text primary key,
  enabled boolean not null,
  note text,
  changed_at timestamptz not null default now()
);
alter table public.ops_switches enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.ops_switches from anon, authenticated, service_role;
    grant select on public.ops_switches to service_role;
  end if;
end $$;

insert into public.ops_switches (key, enabled, note) values
  ('content_freeze',        true, 'Published reports, profiles and report images are read-only.'),
  ('research_queue_paused', true, 'Research jobs do not run.'),
  ('social_posting_paused', true, 'Nothing is sent to X or Buffer.'),
  ('image_jobs_paused',     true, 'Scheduled image generation does not run.')
on conflict (key) do update set enabled = excluded.enabled, note = excluded.note, changed_at = now();

-- Missing row counts as frozen (fail closed).
create or replace function public.content_frozen() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.ops_switches where key = 'content_freeze'), true)
$$;

-- TG_ARGV[0]: how "published" is stored ('published_flag' or 'status').
-- TG_ARGV[1..]: bookkeeping columns that may change on a published row.
create or replace function public.enforce_content_freeze() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb;
  n jsonb;
  was_live boolean := false;
  now_live boolean := false;
  allowed text[] := coalesce(TG_ARGV[1:], '{}'::text[]);
  flag_cols text[];
  changed text[];
  label text;
begin
  if not public.content_frozen() then
    if TG_OP = 'DELETE' then return old; end if;
    return new;
  end if;

  if TG_OP in ('UPDATE', 'DELETE') then o := to_jsonb(old); end if;
  if TG_OP in ('INSERT', 'UPDATE') then n := to_jsonb(new); end if;

  if TG_ARGV[0] = 'published_flag' then
    was_live := coalesce((o ->> 'published')::boolean, false);
    now_live := coalesce((n ->> 'published')::boolean, false);
    flag_cols := array['published', 'published_at', 'featured'];
  else
    was_live := coalesce(o ->> 'status', '') = 'published';
    now_live := coalesce(n ->> 'status', '') = 'published';
    flag_cols := array['status', 'featured'];
  end if;

  -- Name the record as it currently stands, not as the blocked write would rename it.
  label := coalesce(o ->> 'title', o ->> 'full_name', o ->> 'name', o ->> 'topic',
                    n ->> 'title', n ->> 'full_name', n ->> 'name', n ->> 'topic', 'this record');

  if TG_OP = 'INSERT' and now_live then
    raise exception using errcode = 'UT001',
      message = format('Content freeze is on: nothing new can be published ("%s").', label);
  end if;

  if TG_OP = 'DELETE' then
    if was_live then
      raise exception using errcode = 'UT001',
        message = format('Content freeze is on: "%s" is published and cannot be deleted. Unpublish it instead.', label);
    end if;
    return old;
  end if;

  if TG_OP = 'UPDATE' then
    if not was_live and now_live then
      raise exception using errcode = 'UT001',
        message = format('Content freeze is on: "%s" cannot be published until the freeze is lifted.', label);
    end if;
    if was_live then
      select coalesce(array_agg(k order by k), '{}') into changed
      from jsonb_object_keys(n) k
      where (o -> k) is distinct from (n -> k)
        and not (k = any (allowed))
        and not (not now_live and k = any (flag_cols));
      if array_length(changed, 1) > 0 then
        raise exception using errcode = 'UT001',
          message = format('Content freeze is on: "%s" is published and cannot be changed (%s). Unpublish it first or lift the freeze.',
                           label, array_to_string(changed, ', '));
      end if;
    end if;
  end if;

  return new;
end $$;

-- Images belong to a report: frozen while that report is published.
create or replace function public.enforce_image_freeze() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t text[];
begin
  if not public.content_frozen() then
    if TG_OP = 'DELETE' then return old; end if;
    return new;
  end if;
  if TG_OP = 'INSERT' then t := array[new.topic];
  elsif TG_OP = 'DELETE' then t := array[old.topic];
  else t := array[old.topic, new.topic];
  end if;
  if exists (select 1 from public.topic_dossiers d where d.published and d.topic = any (t)) then
    raise exception using errcode = 'UT001',
      message = format('Content freeze is on: images for the published report "%s" cannot be changed.', coalesce(new.topic, old.topic));
  end if;
  if TG_OP = 'DELETE' then return old; end if;
  return new;
end $$;

create or replace function public.block_truncate_when_frozen() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.content_frozen() then
    raise exception using errcode = 'UT001',
      message = format('Content freeze is on: %s cannot be truncated.', TG_TABLE_NAME);
  end if;
  return null;
end $$;

drop trigger if exists content_freeze on public.topic_dossiers;
create trigger content_freeze before insert or update or delete on public.topic_dossiers
  for each row execute function public.enforce_content_freeze(
    'published_flag', 'updated_at', 'editorial_review', 'link_checked_at', 'last_researched_at', 'pinecone_id');

drop trigger if exists content_freeze on public.people_cards;
create trigger content_freeze before insert or update or delete on public.people_cards
  for each row execute function public.enforce_content_freeze(
    'status', 'updated_at', 'last_researched_at', 'pinecone_id');

drop trigger if exists content_freeze on public.institution_cards;
create trigger content_freeze before insert or update or delete on public.institution_cards
  for each row execute function public.enforce_content_freeze(
    'status', 'updated_at', 'last_researched_at', 'pinecone_id');

drop trigger if exists content_freeze on public.topic_images;
create trigger content_freeze before insert or update or delete on public.topic_images
  for each row execute function public.enforce_image_freeze();

drop trigger if exists content_freeze_truncate on public.topic_dossiers;
create trigger content_freeze_truncate before truncate on public.topic_dossiers
  for each statement execute function public.block_truncate_when_frozen();
drop trigger if exists content_freeze_truncate on public.people_cards;
create trigger content_freeze_truncate before truncate on public.people_cards
  for each statement execute function public.block_truncate_when_frozen();
drop trigger if exists content_freeze_truncate on public.institution_cards;
create trigger content_freeze_truncate before truncate on public.institution_cards
  for each statement execute function public.block_truncate_when_frozen();
drop trigger if exists content_freeze_truncate on public.topic_images;
create trigger content_freeze_truncate before truncate on public.topic_images
  for each statement execute function public.block_truncate_when_frozen();
