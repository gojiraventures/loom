-- 017: the release gate (Mike, 26 Dec). Published reports are locked: their text, their reader plan,
-- the cards shown on them and their audio script change only through release(), which requires a
-- gate run on that exact version and Mike's approval from his logged-in account. Taking things down
-- (unpublish, hide a section, undo a release) is always one step and is logged.
--
-- What this cannot stop: the database owner (the Supabase SQL editor, the postgres password, and the
-- claude.ai Supabase connector) can switch triggers off or write approvals directly. Every change
-- to a locked table and every change to the lock itself is logged in release_log (hash-chained), and
-- release_watch() compares every live report with its last approved version; the hourly check (sent
-- from the site on Vercel) emails Mike on any mismatch, a broken log chain or a change to the lock, and
-- a daily note says "all pages match" with the log's latest fingerprint: no daily note means the check is down.

-- ── Who can approve ─────────────────────────────────────────────────────────
-- Keyed by the account's user id, not the email: an email with no account (mike@xfuel.ai has none)
-- could otherwise be registered by anyone and approve. Both the id and the email in the login must match.
create table if not exists public.gate_admins (user_id uuid primary key, email text not null);
insert into public.gate_admins values ('3a5743a4-d434-4507-b07e-76adc69a6d9b', 'mikeburnsinnovate@gmail.com') on conflict do nothing;

-- Mike's account, logged in (any method). Enough to take things down, so he is never locked out of that.
create or replace function public.gate_admin_any() returns text
language plpgsql stable security definer set search_path = public as $$
declare c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if c is not null and c ->> 'role' = 'authenticated'
     and exists (select 1 from public.gate_admins a where a.user_id::text = c ->> 'sub' and a.email = c ->> 'email') then
    return c ->> 'email';
  end if;
  return null;
end $$;

-- Mike's account with two-step login completed in this session (aal2). Needed for anything that can
-- put words on a live page: approving a release, signing off a claim, undoing to an older version.
create or replace function public.gate_admin_email() returns text
language plpgsql stable security definer set search_path = public as $$
declare c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
  if public.gate_admin_any() is not null and c ->> 'aal' = 'aal2' then return c ->> 'email'; end if;
  return null;
end $$;

-- ── What readers see, and its fingerprint ───────────────────────────────────
-- Columns no public page, API, sitemap or Muse route reads (checked against the code, 26 Dec), and
-- the publish flags, are not part of a version: research bookkeeping may update them on a live report.
create or replace function public.reader_columns(d public.topic_dossiers) returns jsonb
language sql stable set search_path = public as $$
  select to_jsonb(d) - array['updated_at', 'editorial_review', 'link_checked_at', 'last_researched_at',
                             'pinecone_id', 'published', 'published_at', 'featured',
                             'total_sessions', 'total_findings', 'total_sources', 'key_open_questions', 'accumulated_knowledge',
                             'finding_count_cumulative', 'source_count_cumulative', 'audio_generated_at', 'recommended_components']
$$;

-- The cards shown on a report, exactly as the page loads them (src/lib/topics.ts getTopicEntities):
-- linked people and institutions that are published and have a slug, each with the role and context
-- of its strongest link (the page shows the context in place of the bio when there is one).
create or replace function public.live_cards(dossier uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(c order by c ->> 'kind', c ->> 'slug'), '[]'::jsonb) from (
    (select distinct on (p.id) jsonb_build_object('kind', 'person', 'slug', p.slug, 'name', p.full_name, 'bio', p.short_bio,
             'role', pt.role, 'context', pt.context, 'relevance', pt.relevance_score) c
      from public.people_topics pt join public.people p on p.id = pt.person_id
      where pt.topic_id = dossier and p.status = 'published' and p.slug is not null
      order by p.id, coalesce(pt.relevance_score, 0) desc, pt.id)
    union all
    (select distinct on (i.id) jsonb_build_object('kind', 'institution', 'slug', i.slug, 'name', i.name, 'bio', i.short_bio,
             'role', it.role, 'context', it.context, 'relevance', it.relevance_score)
      from public.institution_topics it join public.institutions i on i.id = it.institution_id
      where it.topic_id = dossier and i.status = 'published' and i.slug is not null
      order by i.id, coalesce(it.relevance_score, 0) desc, it.id)
  ) x
$$;

create or replace function public.release_fingerprint(report jsonb, plan jsonb, cards jsonb) returns text
language sql immutable as $$ select md5(jsonb_build_array(report, coalesce(plan, '{}'::jsonb), coalesce(cards, '[]'::jsonb))::text) $$;

create or replace function public.live_fingerprint(dossier uuid) returns text
language sql stable security definer set search_path = public as $$
  select public.release_fingerprint(public.reader_columns(d),
           (select p.plan from public.report_reader_plans p where p.dossier_id = d.id),
           public.live_cards(d.id))
  from public.topic_dossiers d where d.id = dossier
$$;

-- ── The log: add-only and hash-chained ──────────────────────────────────────
create table if not exists public.release_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  action text not null,           -- baseline | release | take_down | hide_section | card_down | undo_release | lock_changed | lock_off | lock_on | signoff
  dossier_id uuid,
  candidate_id uuid,
  fingerprint text,               -- the live version after this entry, when it applies to a report
  actor text not null default current_user,
  actor_email text,
  details jsonb not null default '{}'::jsonb,
  prev_hash text,
  hash text
);
create or replace function public.release_log_chain() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(170017);   -- one writer at a time keeps the chain intact
  new.at := clock_timestamp();
  new.actor := current_user;
  new.actor_email := coalesce(new.actor_email, public.gate_admin_any());
  select l.hash into new.prev_hash from public.release_log l order by l.id desc limit 1;
  new.hash := md5(coalesce(new.prev_hash, '') || jsonb_build_array(new.id, new.at, new.action, new.dossier_id, new.candidate_id,
                  new.fingerprint, new.actor, new.actor_email, new.details)::text);
  return new;
end $$;
drop trigger if exists release_log_chain on public.release_log;
create trigger release_log_chain before insert on public.release_log for each row execute function public.release_log_chain();

create or replace function public.release_log_append_only() returns trigger
language plpgsql set search_path = public as $$
begin raise exception using errcode = 'UT002', message = 'release_log is add-only: entries cannot be changed or removed.'; end $$;
drop trigger if exists release_log_append_only on public.release_log;
create trigger release_log_append_only before update or delete on public.release_log for each row execute function public.release_log_append_only();
drop trigger if exists release_log_no_truncate on public.release_log;
create trigger release_log_no_truncate before truncate on public.release_log for each statement execute function public.release_log_append_only();

-- Recomputes the chain; returns the first broken entry, or null when intact.
create or replace function public.release_log_broken_at() returns bigint
language plpgsql stable security definer set search_path = public as $$
declare r record; prev text := null; expect text;
begin
  for r in select * from public.release_log order by id loop
    expect := md5(coalesce(prev, '') || jsonb_build_array(r.id, r.at, r.action, r.dossier_id, r.candidate_id,
                  r.fingerprint, r.actor, r.actor_email, r.details)::text);
    if r.prev_hash is distinct from prev or r.hash is distinct from expect then return r.id; end if;
    prev := r.hash;
  end loop;
  return null;
end $$;

-- ── Candidates, gate runs, sign-offs, approvals ─────────────────────────────
create table if not exists public.release_candidates (
  id uuid primary key default gen_random_uuid(),
  dossier_id uuid not null references public.topic_dossiers(id) on delete cascade,
  is_new_report boolean not null,
  plan jsonb not null,
  card_edits jsonb not null default '[]'::jsonb,   -- [{kind:'person'|'institution', slug, bio?, context?}]; context is this report's link text
  report jsonb,                                    -- reader columns when the candidate was made
  cards jsonb,                                     -- the cards after card_edits
  fingerprint text,
  batch text,
  note text,
  created_by text not null default current_user,
  created_at timestamptz not null default now()
);

create or replace function public.cards_after(dossier uuid, edits jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(case when e is null then c
                                 else c || jsonb_strip_nulls(jsonb_build_object('bio', e -> 'bio', 'context', e -> 'context')) end
                            order by c ->> 'kind', c ->> 'slug'), '[]'::jsonb)
  from jsonb_array_elements(public.live_cards(dossier)) c
  left join lateral (select x e from jsonb_array_elements(edits) x
                     where x ->> 'kind' = c ->> 'kind' and x ->> 'slug' = c ->> 'slug' limit 1) m on true
$$;

create or replace function public.release_candidate_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select public.reader_columns(d) into new.report from public.topic_dossiers d where d.id = new.dossier_id;
  new.cards := public.cards_after(new.dossier_id, new.card_edits);
  new.fingerprint := public.release_fingerprint(new.report, new.plan, new.cards);
  return new;
end $$;
drop trigger if exists release_candidate_fill on public.release_candidates;
create trigger release_candidate_fill before insert on public.release_candidates for each row execute function public.release_candidate_fill();
create or replace function public.release_candidate_frozen() returns trigger
language plpgsql set search_path = public as $$
begin raise exception using errcode = 'UT002', message = 'A candidate cannot be changed after it is made; make a new one.'; end $$;
drop trigger if exists release_candidate_frozen on public.release_candidates;
create trigger release_candidate_frozen before update on public.release_candidates for each row execute function public.release_candidate_frozen();

create table if not exists public.gate_runs (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.release_candidates(id) on delete cascade,
  fingerprint text not null,
  -- pass: every check passed. improves: a live report's change that adds no new failure of any kind
  -- and introduces nothing false, contradictory or wrongly sourced. fail / could_not_run: never releasable.
  verdict text not null check (verdict in ('pass', 'improves', 'fail', 'could_not_run')),
  fixed jsonb not null default '[]'::jsonb,
  new_failures jsonb not null default '[]'::jsonb,
  still_open jsonb not null default '[]'::jsonb,
  soft_fails jsonb not null default '[]'::jsonb,   -- [{key, claim, source, url, passage}]: need Mike's decision
  checker text not null,
  ran_at timestamptz not null default now()
);

create table if not exists public.release_signoffs (
  id bigserial primary key,
  gate_run_id uuid not null references public.gate_runs(id) on delete cascade,
  claim_key text not null,
  decision text not null check (decision in ('accept', 'cut', 'send_back')),
  decided_by text not null,
  decided_at timestamptz not null default now(),
  unique (gate_run_id, claim_key)
);

create table if not exists public.release_approvals (
  id bigserial primary key,
  candidate_id uuid not null references public.release_candidates(id) on delete cascade,
  gate_run_id uuid not null references public.gate_runs(id),
  fingerprint text not null,
  approved_by text not null,
  approved_at timestamptz not null default now(),
  batch text
);

-- Claims removed for being false: the list lives here, not in a script (Mike, 26 Dec).
create table if not exists public.removed_claims (
  id bigserial primary key,
  dossier_id uuid references public.topic_dossiers(id) on delete cascade,
  claim text not null,
  why text not null,
  removed_at timestamptz not null default now(),
  batch text
);

create table if not exists public.watch_heartbeats (source text primary key, at timestamptz not null default now(), details jsonb);

-- Only the owner holds the token a release writes with; the service key cannot create one.
create table if not exists public.release_in_progress (txid bigint primary key);

-- ── The lock ────────────────────────────────────────────────────────────────
create or replace function public.releasing() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.release_in_progress where txid = txid_current())
$$;

create or replace function public.lock_refuse(what text, label text) returns void
language plpgsql security definer set search_path = public as $$
begin
  raise exception using errcode = 'UT003',
    message = format('Published reports are locked: %s on "%s" needs a gate run and Mike''s approval (release), or a take-down.', what, label);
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
    insert into public.release_log (action, dossier_id, fingerprint, details)
    values ('take_down', old.id, null, jsonb_build_object('how', 'unpublished', 'reason', nullif(current_setting('release.reason', true), '')));
  end if;
  return new;
end $$;
drop trigger if exists release_lock on public.topic_dossiers;
create trigger release_lock before insert or update or delete on public.topic_dossiers for each row execute function public.enforce_release_lock_dossier();

create or replace function public.dossier_is_live(dossier uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select published from public.topic_dossiers where id = dossier), false)
$$;

create or replace function public.enforce_release_lock_plan() returns trigger
language plpgsql security definer set search_path = public as $$
declare d uuid := case when TG_OP = 'DELETE' then old.dossier_id else new.dossier_id end;
begin
  if public.releasing() or not public.dossier_is_live(d) then if TG_OP = 'DELETE' then return old; end if; return new; end if;
  perform public.lock_refuse('changing the reader plan', (select coalesce(title, topic) from public.topic_dossiers where id = d));
  return null;
end $$;
drop trigger if exists release_lock on public.report_reader_plans;
create trigger release_lock before insert or update or delete on public.report_reader_plans for each row execute function public.enforce_release_lock_plan();

-- A card readers see on a live report cannot change or be newly shown without a release. Taking a
-- card down (unpublishing the person or institution) is always allowed and is logged per report,
-- with that report's new version, so the hourly check does not mistake it for an unapproved change.
create or replace function public.enforce_release_lock_entity() returns trigger
language plpgsql security definer set search_path = public as $$
declare kind text := case when TG_TABLE_NAME = 'people' then 'person' else 'institution' end;
        o jsonb := to_jsonb(old); n jsonb; label text; d uuid; was_shown boolean; now_shown boolean; ok boolean; cards jsonb;
begin
  if public.releasing() then if TG_OP = 'DELETE' then return old; end if; return new; end if;
  if TG_OP = 'UPDATE' then n := to_jsonb(new); end if;
  label := coalesce(o ->> 'full_name', o ->> 'name', 'card');
  -- Hide, don't delete: a card shown on a live report is unpublished, never deleted.
  if TG_OP = 'DELETE' and o ->> 'status' = 'published' and exists (
       select 1 from public.people_topics pt where kind = 'person' and pt.person_id = old.id and public.dossier_is_live(pt.topic_id)
       union all select 1 from public.institution_topics it where kind = 'institution' and it.institution_id = old.id and public.dossier_is_live(it.topic_id)) then
    perform public.lock_refuse('deleting a card shown on a live report (unpublish it instead)', label);
  end if;
  was_shown := o ->> 'status' = 'published' and o ->> 'slug' is not null;
  now_shown := TG_OP = 'UPDATE' and n ->> 'status' = 'published' and n ->> 'slug' is not null;
  for d in select x.topic_id from (
             select pt.topic_id from public.people_topics pt where kind = 'person' and pt.person_id = old.id
             union select it.topic_id from public.institution_topics it where kind = 'institution' and it.institution_id = old.id) x
           where public.dossier_is_live(x.topic_id) loop
    if now_shown and not was_shown then perform public.lock_refuse('showing a new card', label); end if;
    if was_shown and now_shown and (o ->> 'full_name', o ->> 'name', o ->> 'short_bio', o ->> 'slug') is distinct from (n ->> 'full_name', n ->> 'name', n ->> 'short_bio', n ->> 'slug') then
      perform public.lock_refuse('changing a card', label);
    end if;
    if was_shown and not now_shown then
      ok := public.live_fingerprint(d) is not distinct from public.approved_fingerprint(d);
      select coalesce(jsonb_agg(c), '[]'::jsonb) into cards from jsonb_array_elements(public.live_cards(d)) c
       where not (c ->> 'kind' = kind and c ->> 'slug' = o ->> 'slug');
      insert into public.release_log (action, dossier_id, fingerprint, details)
      select 'card_down', d,
             case when ok then '' else 'unapproved:' end || public.release_fingerprint(public.reader_columns(t), (select p.plan from public.report_reader_plans p where p.dossier_id = d), cards),
             jsonb_build_object('path', 'card:' || kind || ':' || (o ->> 'slug'), 'reason', 'card taken down (unpublished)')
      from public.topic_dossiers t where t.id = d;
    end if;
  end loop;
  if TG_OP = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists release_lock on public.people;
create trigger release_lock before update or delete on public.people for each row execute function public.enforce_release_lock_entity();
drop trigger if exists release_lock on public.institutions;
create trigger release_lock before update or delete on public.institutions for each row execute function public.enforce_release_lock_entity();

create or replace function public.card_shown(tbl text, entity uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when tbl = 'people_topics'
    then exists (select 1 from public.people p where p.id = entity and p.status = 'published' and p.slug is not null)
    else exists (select 1 from public.institutions i where i.id = entity and i.status = 'published' and i.slug is not null) end
$$;

-- Adding, moving or removing a card readers see on a live report needs a release. Links to cards
-- readers do not see (unpublished people and institutions) change nothing on the page.
create or replace function public.enforce_release_lock_link() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb := case when TG_OP <> 'INSERT' then to_jsonb(old) end; n jsonb := case when TG_OP <> 'DELETE' then to_jsonb(new) end;
        col text := case when TG_TABLE_NAME = 'people_topics' then 'person_id' else 'institution_id' end;
        before_live boolean; after_live boolean; d uuid;
begin
  if public.releasing() then if TG_OP = 'DELETE' then return old; end if; return new; end if;
  before_live := o is not null and public.dossier_is_live((o ->> 'topic_id')::uuid) and public.card_shown(TG_TABLE_NAME, (o ->> col)::uuid);
  after_live := n is not null and public.dossier_is_live((n ->> 'topic_id')::uuid) and public.card_shown(TG_TABLE_NAME, (n ->> col)::uuid);
  if (before_live or after_live)
     and (o is null or n is null or (o ->> 'topic_id', o ->> col, o ->> 'role', o ->> 'context', o ->> 'relevance_score')
                                    is distinct from (n ->> 'topic_id', n ->> col, n ->> 'role', n ->> 'context', n ->> 'relevance_score')) then
    d := coalesce((n ->> 'topic_id')::uuid, (o ->> 'topic_id')::uuid);
    perform public.lock_refuse('changing the cards shown', (select coalesce(title, topic) from public.topic_dossiers where id = d));
  end if;
  if TG_OP = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists release_lock on public.people_topics;
create trigger release_lock before insert or update or delete on public.people_topics for each row execute function public.enforce_release_lock_link();
drop trigger if exists release_lock on public.institution_topics;
create trigger release_lock before insert or update or delete on public.institution_topics for each row execute function public.enforce_release_lock_link();

-- For the approval screen (read only): the live version of a report, and whether a candidate still
-- matches the report as it stands (if not, it needs a new gate run before it can be approved).
create or replace function public.live_version(dossier uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('report', public.reader_columns(d), 'plan', (select p.plan from public.report_reader_plans p where p.dossier_id = d.id),
                            'cards', public.live_cards(d.id), 'published', d.published, 'fingerprint', public.live_fingerprint(d.id))
  from public.topic_dossiers d where d.id = dossier
$$;
create or replace function public.candidate_is_current(cand uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.release_fingerprint(public.reader_columns(d), c.plan, public.cards_after(c.dossier_id, c.card_edits)) = c.fingerprint
  from public.release_candidates c join public.topic_dossiers d on d.id = c.dossier_id where c.id = cand
$$;

-- ── Release (gate run + Mike's approval, for this exact version) ────────────
create or replace function public.release_one(cand uuid, batch_label text) returns text
language plpgsql security definer set search_path = public as $$
declare
  c public.release_candidates; g public.gate_runs; who text := public.gate_admin_email();
  live_now text; prior jsonb; others uuid[]; o uuid;
begin
  if who is null then raise exception using errcode = 'UT004', message = 'Only Mike''s logged-in account can approve a release, with two-step login.'; end if;
  select * into c from public.release_candidates where id = cand;
  if not found then raise exception 'No such candidate.'; end if;
  select * into g from public.gate_runs where candidate_id = cand and fingerprint = c.fingerprint order by ran_at desc limit 1;
  if not found then raise exception using errcode = 'UT004', message = 'No gate run for this exact version.'; end if;
  if g.verdict not in ('pass', 'improves') or (c.is_new_report and g.verdict <> 'pass') then
    raise exception using errcode = 'UT004', message = format('The gate did not pass this version (%s).', g.verdict);
  end if;
  if exists (select 1 from jsonb_array_elements(g.soft_fails) s
             where not exists (select 1 from public.release_signoffs so where so.gate_run_id = g.id and so.claim_key = s ->> 'key' and so.decision = 'accept')) then
    raise exception using errcode = 'UT004', message = 'Every claim waiting for your sign-off must be accepted before release.';
  end if;
  if c.is_new_report and exists (select 1 from public.gate_fix_items f where f.dossier_id = c.dossier_id and f.status = 'open') then
    raise exception using errcode = 'UT004', message = 'A new report cannot be released with open fix items.';
  end if;
  -- Changed after approval? The report, its cards, or anything else in this version.
  select public.release_fingerprint(public.reader_columns(d), c.plan, public.cards_after(c.dossier_id, c.card_edits))
    into live_now from public.topic_dossiers d where d.id = c.dossier_id;
  if live_now is distinct from c.fingerprint then
    raise exception using errcode = 'UT004', message = 'This report changed after the gate run; it needs a new gate run and approval.';
  end if;

  prior := jsonb_build_object('plan', (select p.plan from public.report_reader_plans p where p.dossier_id = c.dossier_id),
                              'cards', public.live_cards(c.dossier_id),
                              'published', public.dossier_is_live(c.dossier_id));
  select array_agg(distinct x.topic_id) into others from (
    select pt.topic_id from jsonb_array_elements(c.card_edits) e join public.people p on p.slug = e ->> 'slug' and e ->> 'kind' = 'person' join public.people_topics pt on pt.person_id = p.id
    union select it.topic_id from jsonb_array_elements(c.card_edits) e join public.institutions i on i.slug = e ->> 'slug' and e ->> 'kind' = 'institution' join public.institution_topics it on it.institution_id = i.id
  ) x where x.topic_id <> c.dossier_id;

  insert into public.release_in_progress values (txid_current()) on conflict do nothing;
  insert into public.release_approvals (candidate_id, gate_run_id, fingerprint, approved_by, batch) values (c.id, g.id, c.fingerprint, who, batch_label);
  insert into public.report_reader_plans (dossier_id, plan, approved_by, gate_run, note)
  values (c.dossier_id, c.plan, who, g.id::text, c.note)
  on conflict (dossier_id) do update set plan = excluded.plan, approved_by = excluded.approved_by, approved_at = now(), gate_run = excluded.gate_run, note = excluded.note;
  update public.people p set short_bio = e ->> 'bio' from jsonb_array_elements(c.card_edits) e where e ? 'bio' and e ->> 'kind' = 'person' and p.slug = e ->> 'slug';
  update public.institutions i set short_bio = e ->> 'bio' from jsonb_array_elements(c.card_edits) e where e ? 'bio' and e ->> 'kind' = 'institution' and i.slug = e ->> 'slug';
  update public.people_topics pt set context = e ->> 'context' from jsonb_array_elements(c.card_edits) e, public.people p
   where e ? 'context' and e ->> 'kind' = 'person' and p.slug = e ->> 'slug' and pt.person_id = p.id and pt.topic_id = c.dossier_id;
  update public.institution_topics it set context = e ->> 'context' from jsonb_array_elements(c.card_edits) e, public.institutions i
   where e ? 'context' and e ->> 'kind' = 'institution' and i.slug = e ->> 'slug' and it.institution_id = i.id and it.topic_id = c.dossier_id;
  if c.is_new_report then update public.topic_dossiers set published = true, published_at = coalesce(published_at, now()) where id = c.dossier_id; end if;
  delete from public.release_in_progress where txid = txid_current();

  insert into public.release_log (action, dossier_id, candidate_id, fingerprint, actor_email, details)
  values ('release', c.dossier_id, c.id, public.live_fingerprint(c.dossier_id), who,
          jsonb_build_object('gate_run', g.id, 'verdict', g.verdict, 'batch', batch_label, 'prior', prior));
  -- A card shared with other live reports changes them too: record their new versions.
  foreach o in array coalesce(others, '{}') loop
    if public.dossier_is_live(o) then
      insert into public.release_log (action, dossier_id, candidate_id, fingerprint, actor_email, details)
      values ('release', o, c.id, public.live_fingerprint(o), who, jsonb_build_object('via', 'shared card in release of ' || c.dossier_id));
    end if;
  end loop;
  return public.live_fingerprint(c.dossier_id);
end $$;

-- One screen, several reports: each still tied to its own exact version. Stops at the first refusal.
create or replace function public.release_batch(cands uuid[], batch_label text) returns integer
language plpgsql security definer set search_path = public as $$
declare x uuid; n integer := 0;
begin
  foreach x in array cands loop perform public.release_one(x, batch_label); n := n + 1; end loop;
  return n;
end $$;

create or replace function public.decide_signoff(run uuid, claim text, choice text) returns void
language plpgsql security definer set search_path = public as $$
declare who text := public.gate_admin_email();
begin
  if who is null then raise exception using errcode = 'UT004', message = 'Only Mike''s logged-in account can sign off a claim, with two-step login.'; end if;
  if choice not in ('accept', 'cut', 'send_back') then raise exception 'Choose accept, cut or send_back.'; end if;
  insert into public.release_signoffs as so (gate_run_id, claim_key, decision, decided_by) values (run, claim, choice, who)
  on conflict (gate_run_id, claim_key) do update set decision = excluded.decision, decided_by = excluded.decided_by, decided_at = now();
  insert into public.release_log (action, dossier_id, details, actor_email)
  select 'signoff', c.dossier_id, jsonb_build_object('gate_run', run, 'claim', claim, 'decision', choice), who
  from public.gate_runs g join public.release_candidates c on c.id = g.candidate_id where g.id = run;
end $$;

-- ── Take-downs: always one step, no gate run, logged ────────────────────────
create or replace function public.take_down_report(dossier uuid, reason text) returns void
language plpgsql security definer set search_path = public as $$
declare who text := public.gate_admin_any();
begin
  if who is null then raise exception using errcode = 'UT004', message = 'Only Mike''s logged-in account can take a report down here.'; end if;
  perform set_config('release.reason', reason, true);
  update public.topic_dossiers set published = false where id = dossier;   -- the lock logs it, with the reason
end $$;

-- The version Mike last approved (or the baseline). A take-down done on a page that already holds
-- changes nobody approved must not make those changes look approved: its entry is marked so the
-- hourly check keeps reporting the page until a real release.
create or replace function public.approved_fingerprint(dossier uuid) returns text
language sql stable security definer set search_path = public as $$
  select l.fingerprint from public.release_log l
  where l.dossier_id = dossier and l.action in ('baseline', 'release', 'hide_section', 'undo_release', 'card_down')
  order by l.id desc limit 1
$$;
create or replace function public.carry_unapproved(dossier uuid, before_ok boolean) returns text
language sql stable security definer set search_path = public as $$
  select case when before_ok then public.live_fingerprint(dossier) else 'unapproved:' || public.live_fingerprint(dossier) end
$$;

create or replace function public.hide_section(dossier uuid, path text, reason text) returns text
language plpgsql security definer set search_path = public as $$
declare who text := public.gate_admin_any(); p jsonb; ok boolean := public.live_fingerprint(dossier) is not distinct from public.approved_fingerprint(dossier);
begin
  if who is null then raise exception using errcode = 'UT004', message = 'Only Mike''s logged-in account can hide a section.'; end if;
  select plan into p from public.report_reader_plans where dossier_id = dossier;
  p := coalesce(p, '{"hides":[],"edits":[],"hide_entities":[],"hide_audio":false}'::jsonb);
  -- 'audio' hides the audio overview; 'card:<kind>:<slug>' hides one card on this report; anything else is a field.
  if path = 'audio' then
    p := jsonb_set(p, '{hide_audio}', 'true'::jsonb);
  elsif path like 'card:%' then
    p := jsonb_set(p, '{hide_entities}', coalesce(p -> 'hide_entities', '[]'::jsonb) || to_jsonb(split_part(path, ':', 3)));
  else
    p := jsonb_set(p, '{hides}', coalesce(p -> 'hides', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('kind', 'field', 'path', path, 'why', 'taken_down', 'reason', reason)));
  end if;
  insert into public.release_in_progress values (txid_current()) on conflict do nothing;
  insert into public.report_reader_plans (dossier_id, plan, approved_by, gate_run, note) values (dossier, p, who, 'take-down', 'hide_section')
  on conflict (dossier_id) do update set plan = excluded.plan, approved_by = excluded.approved_by, approved_at = now(), gate_run = excluded.gate_run;
  delete from public.release_in_progress where txid = txid_current();
  insert into public.release_log (action, dossier_id, fingerprint, actor_email, details)
  values ('hide_section', dossier, public.carry_unapproved(dossier, ok), who, jsonb_build_object('path', path, 'reason', reason));
  return public.live_fingerprint(dossier);
end $$;

-- Puts back what the last release (not already undone) replaced. Sections hidden after that release
-- stay hidden: an undo never brings back anything taken down. The app warns first if the older
-- version holds a claim on removed_claims and offers hide_section instead.
create or replace function public.undo_release(dossier uuid) returns text
language plpgsql security definer set search_path = public as $$
declare who text := public.gate_admin_email(); l public.release_log; prior jsonb; p jsonb; h record;
        ok boolean := public.live_fingerprint(dossier) is not distinct from public.approved_fingerprint(dossier);
begin
  if who is null then raise exception using errcode = 'UT004', message = 'Only Mike''s logged-in account can undo a release, with two-step login.'; end if;
  select * into l from public.release_log r where r.dossier_id = dossier and r.action = 'release' and r.details ? 'prior'
    and not exists (select 1 from public.release_log u where u.action = 'undo_release' and u.dossier_id = dossier and (u.details ->> 'undid')::bigint = r.id)
    order by r.id desc limit 1;
  if not found then raise exception 'Nothing to undo.'; end if;
  prior := l.details -> 'prior';
  p := case when jsonb_typeof(prior -> 'plan') = 'object' then prior -> 'plan' end;
  for h in select r.details from public.release_log r where r.dossier_id = dossier and r.action = 'hide_section' and r.id > l.id order by r.id loop
    p := coalesce(p, '{"hides":[],"edits":[],"hide_entities":[],"hide_audio":false}'::jsonb);
    if h.details ->> 'path' = 'audio' then p := jsonb_set(p, '{hide_audio}', 'true'::jsonb);
    elsif h.details ->> 'path' like 'card:%' then p := jsonb_set(p, '{hide_entities}', coalesce(p -> 'hide_entities', '[]'::jsonb) || to_jsonb(split_part(h.details ->> 'path', ':', 3)));
    else p := jsonb_set(p, '{hides}', coalesce(p -> 'hides', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('kind', 'field', 'path', h.details ->> 'path', 'why', 'taken_down', 'reason', h.details ->> 'reason')));
    end if;
  end loop;
  insert into public.release_in_progress values (txid_current()) on conflict do nothing;
  if p is null then
    delete from public.report_reader_plans where dossier_id = dossier;
  else
    insert into public.report_reader_plans (dossier_id, plan, approved_by, gate_run, note) values (dossier, p, who, 'undo', 'undo_release')
    on conflict (dossier_id) do update set plan = excluded.plan, approved_by = excluded.approved_by, approved_at = now(), gate_run = excluded.gate_run, note = excluded.note;
  end if;
  update public.people pp set short_bio = c ->> 'bio' from jsonb_array_elements(prior -> 'cards') c where c ->> 'kind' = 'person' and pp.slug = c ->> 'slug' and pp.short_bio is distinct from c ->> 'bio';
  update public.institutions i set short_bio = c ->> 'bio' from jsonb_array_elements(prior -> 'cards') c where c ->> 'kind' = 'institution' and i.slug = c ->> 'slug' and i.short_bio is distinct from c ->> 'bio';
  update public.people_topics pt set context = c ->> 'context' from jsonb_array_elements(prior -> 'cards') c, public.people pp
   where c ->> 'kind' = 'person' and pp.slug = c ->> 'slug' and pt.person_id = pp.id and pt.topic_id = dossier and pt.context is distinct from c ->> 'context';
  update public.institution_topics it set context = c ->> 'context' from jsonb_array_elements(prior -> 'cards') c, public.institutions i
   where c ->> 'kind' = 'institution' and i.slug = c ->> 'slug' and it.institution_id = i.id and it.topic_id = dossier and it.context is distinct from c ->> 'context';
  if not coalesce((prior ->> 'published')::boolean, true) then update public.topic_dossiers set published = false where id = dossier; end if;
  delete from public.release_in_progress where txid = txid_current();
  insert into public.release_log (action, dossier_id, candidate_id, fingerprint, actor_email, details)
  values ('undo_release', dossier, l.candidate_id, public.carry_unapproved(dossier, ok), who, jsonb_build_object('undid', l.id));
  return public.live_fingerprint(dossier);
end $$;

-- ── The hourly check ────────────────────────────────────────────────────────
-- Every live report whose current version is not the last one approved, plus a broken log chain.
create or replace function public.release_watch() returns table (dossier_id uuid, title text, approved text, live text, problem text)
language sql stable security definer set search_path = public as $$
  with last as (
    select distinct on (l.dossier_id) l.dossier_id, l.fingerprint, l.action
    from public.release_log l where l.dossier_id is not null and l.action in ('baseline', 'release', 'hide_section', 'undo_release', 'card_down')
    order by l.dossier_id, l.id desc
  )
  select d.id, coalesce(d.title, d.topic), last.fingerprint, public.live_fingerprint(d.id),
         case when last.fingerprint is null then 'live but never approved'
              when last.fingerprint like 'unapproved:%' then 'live page still holds changes you never approved'
              else 'live page does not match the approved version' end
  from public.topic_dossiers d left join last on last.dossier_id = d.id
  where d.published and public.live_fingerprint(d.id) is distinct from last.fingerprint
  union all
  select null, 'release log', null, null, format('log chain broken at entry %s', public.release_log_broken_at())
  where public.release_log_broken_at() is not null
$$;

-- The hourly check (the Vercel cron calls it; the site sends any email, the key stays in Vercel). It
-- records a heartbeat and returns what to alert on: live pages that differ from what Mike approved,
-- a broken log chain, changes to the lock since the last run, the lock being off on any table, and
-- the log's size and latest fingerprint (in every alert and in the daily note).
create or replace function public.release_watch_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare prev bigint; out jsonb;
begin
  select (h.details ->> 'log_id')::bigint into prev from public.watch_heartbeats h where h.source = 'vercel';
  out := jsonb_build_object(
    'mismatches', coalesce((select jsonb_agg(to_jsonb(w)) from public.release_watch() w), '[]'::jsonb),
    'lock_changes', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'actor', l.actor, 'details', l.details) order by l.id)
                              from public.release_log l where l.action in ('lock_changed', 'lock_off', 'lock_on') and l.id > coalesce(prev, 0)), '[]'::jsonb),
    'lock_off', coalesce((select jsonb_agg(t order by t) from unnest(array['topic_dossiers', 'report_reader_plans', 'people', 'institutions', 'people_topics', 'institution_topics']) t
                          where not exists (select 1 from pg_trigger g where g.tgrelid = ('public.' || t)::regclass and g.tgname = 'release_lock' and g.tgenabled <> 'D')), '[]'::jsonb),
    'log', (select jsonb_build_object('entries', count(*), 'latest', (select l2.hash from public.release_log l2 order by l2.id desc limit 1)) from public.release_log));
  insert into public.watch_heartbeats as h (source, at, details)
  values ('vercel', now(), out || jsonb_build_object('log_id', (select max(id) from public.release_log)))
  on conflict (source) do update set at = excluded.at, details = excluded.details;
  return out;
end $$;

-- ── Changes to the lock itself are logged (owner access) ────────────────────
create or replace function public.log_lock_change() returns event_trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select * from pg_event_trigger_ddl_commands() loop
    if r.object_identity ~ '(topic_dossiers|report_reader_plans|people|institutions|people_topics|institution_topics|release_|gate_runs|enforce_release_lock|releasing|live_fingerprint)' then
      insert into public.release_log (action, details) values ('lock_changed', jsonb_build_object('command', r.command_tag, 'object', r.object_identity));
    end if;
  end loop;
end $$;
do $$
begin
  drop event trigger if exists release_lock_ddl;
  create event trigger release_lock_ddl on ddl_command_end execute function public.log_lock_change();
exception when insufficient_privilege then
  raise notice 'event trigger not allowed here; the hourly check still compares every live page with its approved version';
end $$;

-- ── Baseline: every report live now is locked as it stands ──────────────────
insert into public.release_log (action, dossier_id, fingerprint, details)
select 'baseline', d.id, public.live_fingerprint(d.id), jsonb_build_object('note', 'locked as live at migration 017; existing problems recorded, not blocking')
from public.topic_dossiers d
where d.published and not exists (select 1 from public.release_log l where l.dossier_id = d.id);

-- ── Access ──────────────────────────────────────────────────────────────────
alter table public.gate_admins enable row level security;
alter table public.release_log enable row level security;
alter table public.release_candidates enable row level security;
alter table public.gate_runs enable row level security;
alter table public.release_signoffs enable row level security;
alter table public.release_approvals enable row level security;
alter table public.removed_claims enable row level security;
alter table public.watch_heartbeats enable row level security;
alter table public.release_in_progress enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.gate_admins, public.release_log, public.release_candidates, public.gate_runs, public.release_signoffs,
                  public.release_approvals, public.removed_claims, public.watch_heartbeats, public.release_in_progress from anon, authenticated, service_role;
    -- The app, scripts and the gate runner (service key): read everything, make candidates, record gate runs and removed claims. Heartbeats only through release_watch_tick.
    grant select on public.release_log, public.release_candidates, public.gate_runs, public.release_signoffs, public.release_approvals, public.removed_claims, public.watch_heartbeats to service_role;
    grant insert on public.release_candidates, public.gate_runs, public.removed_claims to service_role;
    grant usage on sequence public.removed_claims_id_seq to service_role;
    -- Approving, signing off, taking down: only through these functions, which check Mike's login.
    revoke all on function public.release_one(uuid, text), public.release_batch(uuid[], text), public.decide_signoff(uuid, text, text),
                           public.take_down_report(uuid, text), public.hide_section(uuid, text, text), public.undo_release(uuid) from public, anon, service_role;
    grant execute on function public.release_one(uuid, text), public.release_batch(uuid[], text), public.decide_signoff(uuid, text, text),
                              public.take_down_report(uuid, text), public.hide_section(uuid, text, text), public.undo_release(uuid) to authenticated;
    revoke all on function public.release_watch_tick() from public, anon, authenticated;
    grant execute on function public.release_watch(), public.release_watch_tick(), public.live_fingerprint(uuid), public.release_log_broken_at(),
                              public.live_version(uuid), public.candidate_is_current(uuid) to service_role;
  end if;
end $$;

-- Last: the check starts from here, so this migration's own setup is not reported as a change to the lock.
insert into public.watch_heartbeats (source, at, details)
values ('vercel', clock_timestamp(), jsonb_build_object('log_id', (select max(id) from public.release_log), 'note', 'installed'))
on conflict (source) do update set details = jsonb_set(public.watch_heartbeats.details, '{log_id}', to_jsonb((select max(id) from public.release_log)));
