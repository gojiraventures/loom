-- Merge duplicate person entities into their canonical row.
--
-- Each pair is (loser, survivor): the loser is a bare-surname or abbreviated
-- duplicate ("Jackson", "Morris Jessup"), the survivor the fuller canonical
-- record ("John Jackson", "Morris K. Jessup"). For every pair we:
--   1. backfill any bio/photo/date the survivor is missing from the loser, and
--      keep the loser's name as an alias so search still finds it;
--   2. repoint every foreign key (collision- and self-loop-safe) to the survivor;
--   3. delete the loser row.
--
-- Known FALSE positives of the name-token heuristic are deliberately EXCLUDED:
--   Gratian (emperor) vs Gratian (canonist); Paul (apostle) vs Paul Bloom /
--   Pope John Paul II; Pope Gregory I vs Pope Gregory XIII; Becker-Hagens
--   (a malformed two-people entity that needs a split, not a merge).
--
-- Atomic: the whole merge runs in one transaction. If anything fails it rolls
-- back and nothing changes.
--
--   psql "$(cat supabase/.temp/pooler-url)" -f scripts/dedup-people.sql

\set ON_ERROR_STOP on
begin;

do $$
declare
  pairs text[][] := array[
    ['b25db303-1ed7-4cc8-b2ae-fb7f69134d0b','69e852d8-ebca-4650-8442-5ba006fb55dc'], -- Albert C. Koch -> Albert Carl Koch
    ['18108d11-2d4a-4b93-8e1e-740a4f8e1f49','fe491e36-c438-4977-bb4f-3c811e137fe3'], -- Athanasius -> Athanasius of Alexandria
    ['60600a38-8ca1-44b8-b15b-f3f2c7d9a8f9','5ee254e2-9908-4af0-a528-a5affc702f77'], -- Augustine -> Augustine of Hippo
    ['70ab0443-3eab-4928-a9db-cf604f1f57ac','c6b53091-1b92-4777-b29b-526460d1dc48'], -- Boyer -> Pascal Boyer
    ['c8624d2d-1e3f-45bf-9a43-cd3c9aeac98f','5ae6a0c3-c9d1-478f-8e56-8ceff9a4194b'], -- Carl M. Allen -> Carl Meredith Allen
    ['d19eaaba-ac31-41ca-8531-a321ce47036a','5074a1ba-c340-40f4-abff-5914fe980684'], -- H.P. Blavatsky -> Helena Petrovna Blavatsky
    ['52641685-41ac-4391-a32f-f791b12fb5e3','32a02b61-6114-4b1b-a186-dd3999a51bc0'], -- Helge Ingstad -> Helge Marcus Ingstad
    ['bd626094-8e3d-49db-89f0-f66395e450f9','187c5661-e505-448d-b89a-454d1c083a63'], -- Jackson -> John Jackson
    ['c3144d67-52f1-40ee-9da8-10c0644a3823','aa071a21-ece2-4c1e-a6af-dfd3bdbdd1dc'], -- John Michell -> John Frederick Carden Michell
    ['60decfeb-0c0f-4560-a995-c267cc4651bf','5bb828df-5926-479f-9aef-381003dae4cb'], -- Jumper -> Eric Jumper
    ['2b401d80-949e-4930-8a10-338deeafe6f8','4087e5be-d662-4992-a19a-0597831eac02'], -- Marcion -> Marcion of Sinope
    ['1fa48d92-65fe-4caa-b8d4-668e3cf7930c','c234ae61-fa7a-4bc0-bb46-3e4d08e31579'], -- Martin Savage -> Martin J. Savage
    ['dc87497c-57bf-497e-b268-87167634f1f1','6c7f086a-13ea-4649-95f8-50388cbca551'], -- Mau Piailug -> Pius "Mau" Piailug
    ['16f89a7c-9337-46d5-90a2-525daa456d0a','e9205310-d51a-46d5-bfe4-7fc32ac9a7b3'], -- Morris Jessup -> Morris K. Jessup
    ['1a31a509-1ca3-4146-99a2-c76887c87f44','e50f5663-ea62-4a46-ace1-21c60f7e0e09'], -- Ptolemy -> Claudius Ptolemy
    ['1ed53750-695f-47c7-ae08-69f4d95804a4','53cee33f-38fd-4d9f-b302-f12cf8096e56'], -- Reid -> Nicholas Reid
    ['13efc355-c07a-4903-b183-e934e7b09fae','19147f43-6642-49a5-a1bf-c5470da19049'], -- van Beek -> Walter van Beek
    ['19f21440-30b3-4aab-bf92-f39a937f1cfc','20112786-0365-4716-a9fe-180a0d8b5117'], -- Vauban -> Sébastien Le Prestre de Vauban
    ['89384dde-265e-419c-929c-ba1c34caf2e1','8b9e294a-7e60-460a-8020-5a1a76b5bbcf']  -- Vitruvius -> Marcus Vitruvius Pollio
  ];
  i int; loser uuid; survivor uuid; loser_name text;
begin
  for i in 1 .. array_length(pairs,1) loop
    loser := pairs[i][1]::uuid; survivor := pairs[i][2]::uuid;
    select full_name into loser_name from people where id = loser;
    if loser_name is null then
      raise notice 'skip: loser % already gone', loser; continue;
    end if;

    -- 1. fill survivor's gaps from the loser; keep loser name searchable
    update people s set
      birth_year=coalesce(s.birth_year,l.birth_year), death_year=coalesce(s.death_year,l.death_year),
      nationality=coalesce(s.nationality,l.nationality), photo_url=coalesce(s.photo_url,l.photo_url),
      photo_original_url=coalesce(s.photo_original_url,l.photo_original_url),
      photo_storage_path=coalesce(s.photo_storage_path,l.photo_storage_path),
      photo_credit=coalesce(s.photo_credit,l.photo_credit), photo_status=coalesce(s.photo_status,l.photo_status),
      credentials=coalesce(s.credentials,l.credentials), bio=coalesce(s.bio,l.bio),
      short_bio=coalesce(s.short_bio,l.short_bio), credibility_tier=coalesce(s.credibility_tier,l.credibility_tier),
      born_date=coalesce(s.born_date,l.born_date), born_location=coalesce(s.born_location,l.born_location),
      died_date=coalesce(s.died_date,l.died_date), "current_role"=coalesce(s."current_role",l."current_role"),
      website_url=coalesce(s.website_url,l.website_url), twitter_handle=coalesce(s.twitter_handle,l.twitter_handle),
      wikipedia_url=coalesce(s.wikipedia_url,l.wikipedia_url), faith=coalesce(s.faith,l.faith),
      political_party=coalesce(s.political_party,l.political_party),
      aliases=(select array(select distinct x from unnest(coalesce(s.aliases,'{}')||coalesce(l.aliases,'{}')||array[l.full_name]) x where x is not null and x <> s.full_name)),
      known_as=(select array(select distinct x from unnest(coalesce(s.known_as,'{}')||coalesce(l.known_as,'{}')) x where x is not null)),
      research_session_ids=(select array(select distinct x from unnest(coalesce(s.research_session_ids,'{}')||coalesce(l.research_session_ids,'{}')) x))
    from people l where s.id=survivor and l.id=loser;

    -- 2. repoint foreign keys
    -- people_relationships (unique a,b,type; avoid self-loop + duplicate edges)
    delete from people_relationships where (person_a_id=loser and person_b_id=survivor) or (person_a_id=survivor and person_b_id=loser);
    delete from people_relationships t where t.person_a_id=loser and exists (select 1 from people_relationships s where s.person_a_id=survivor and s.person_b_id=t.person_b_id and s.relationship_type=t.relationship_type);
    update people_relationships set person_a_id=survivor where person_a_id=loser;
    delete from people_relationships t where t.person_b_id=loser and exists (select 1 from people_relationships s where s.person_b_id=survivor and s.person_a_id=t.person_a_id and s.relationship_type=t.relationship_type);
    update people_relationships set person_b_id=survivor where person_b_id=loser;
    -- people_topics (unique person,topic,role)
    delete from people_topics t where t.person_id=loser and exists (select 1 from people_topics s where s.person_id=survivor and s.topic_id=t.topic_id and s.role is not distinct from t.role);
    update people_topics set person_id=survivor where person_id=loser;
    -- people_institutions (unique person,institution,relationship[,department])
    delete from people_institutions t where t.person_id=loser and exists (select 1 from people_institutions s where s.person_id=survivor and s.institution_id=t.institution_id and s.relationship is not distinct from t.relationship and s.department_id is not distinct from t.department_id);
    update people_institutions set person_id=survivor where person_id=loser;
    -- pkey-only tables: plain repoint
    update public_discourse set person_id=survivor where person_id=loser;
    update people_media set person_id=survivor where person_id=loser;
    update people_events set person_id=survivor where person_id=loser;
    update people_bio_sections set person_id=survivor where person_id=loser;
    update people_books_link set person_id=survivor where person_id=loser;
    update people_research_queue set person_id=survivor where person_id=loser;
    update claims set person_id=survivor where person_id=loser;
    update external_media set speaker_id=survivor where speaker_id=loser;
    update books set author_person_id=survivor where author_person_id=loser;
    update institutions set founder_person_id=survivor where founder_person_id=loser;
    update trend_signals set person_id=survivor where person_id=loser;
    -- composite-unique tables: repoint non-colliding, drop the rest
    update people_socials t set person_id=survivor where t.person_id=loser and not exists (select 1 from people_socials s where s.person_id=survivor and s.platform is not distinct from t.platform and s.url is not distinct from t.url);
    delete from people_socials where person_id=loser;
    update location_people t set person_id=survivor where t.person_id=loser and not exists (select 1 from location_people s where s.person_id=survivor and s.location_id=t.location_id and s.relationship is not distinct from t.relationship);
    delete from location_people where person_id=loser;
    update trend_rollups t set person_id=survivor where t.person_id=loser and not exists (select 1 from trend_rollups s where s.person_id=survivor and s.period_type=t.period_type and s.period_start=t.period_start);
    delete from trend_rollups where person_id=loser;

    -- 3. remove the duplicate
    delete from people where id=loser;
    raise notice 'merged "%" into %', loser_name, survivor;
  end loop;
end $$;

commit;

-- ── verification ────────────────────────────────────────────────────────────
select count(*) as people_remaining from people;                                    -- expect 228 (was 247)
select count(*) as self_loops from people_relationships where person_a_id = person_b_id;  -- expect 0
select count(*) as orphan_topics from people_topics t where not exists (select 1 from people p where p.id = t.person_id);  -- expect 0
