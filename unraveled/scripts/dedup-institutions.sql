-- Merge duplicate institution entities into their canonical row.
--
-- CURATED by hand: the name-token heuristic is noisy for organizations (generic
-- words like "University", "Church", "Office" collide, and many matches are a
-- parent and its sub-unit, which are real distinct entities / edges). Only
-- unambiguous same-entity duplicates are included here — abbreviations,
-- diacritic variants, and word-order variants.
--
-- EXCLUDED on purpose (NOT the same entity): Vatican vs Vatican Museums/
-- Observatory/City/Telescope; University of Arizona vs Arizona Gazette; U.S.
-- Congress vs Library of Congress; Science vs Journal of Quaternary Science;
-- Smithsonian vs its Bureau; U.S. Air Force vs its School of Aviation Medicine;
-- University of Oxford vs its Math Institute; AIEE vs IEEE (a merger); Catholic
-- Church and Council of Carthage (ambiguous).
--
--   psql "$(cat supabase/.temp/pooler-url)" -f scripts/dedup-institutions.sql

\set ON_ERROR_STOP on
begin;

do $$
declare
  pairs text[][] := array[
    ['9f381d6c-3647-4b18-9c57-f33b21210d0d','983b4183-0865-4ecc-897e-c3d48f8a35c0'], -- Ahnenerbe -> SS Ahnenerbe
    ['5d58b326-c8dc-4999-bf32-6cf27b4b8cdd','69a8d215-9759-4952-bcbe-6c53ea2a13a7'], -- Avro Canada -> Avro (Avro Canada)
    ['657cfee2-9dc3-474e-b965-b7fdd5752c65','8d6e7de5-422a-435d-b000-dbcc9ce4f6f1'], -- CIA -> Central Intelligence Agency (CIA)
    ['29f002a0-5779-4679-868c-6ddc529e88f4','d834f5bc-5cd4-4b64-a4fd-3539fa7a285c'], -- Commonwealth Club -> ... of San Francisco
    ['efca06cc-cbae-4e82-85c3-5a3725765bac','c8f1a135-ced1-4c9a-87bb-4d5391917b55'], -- Ethiopian Orthodox -> ... Tewahedo Church
    ['da38d726-7325-41d2-883c-dc1702c6645c','c8f1a135-ced1-4c9a-87bb-4d5391917b55'], -- Ethiopian Orthodox Church -> ... Tewahedo Church
    ['85262dbc-0974-426f-9921-2c83be6e5de8','edaae6d1-29a9-40cf-8ce4-f6540c64d5d6'], -- FDA -> United States Food and Drug Administration
    ['f17dc1d2-87ab-4c30-a0f8-6c9a89f0f835','327a1f00-1485-43d8-a1be-57aeed3df6fe'], -- Ħal Saflieni Hypogeum -> Hal Saflieni Hypogeum
    ['32985416-7836-43a3-86d6-411af5215d14','1695d174-8f13-4b95-a8d5-f48df21ef36e'], -- Joint Intelligence Objectives Agency -> JIOA
    ['490cf47a-80bd-464c-89a3-93f17ce4ee5d','00dda6f8-6e01-4f15-b32d-e8d3f92f5b3d'], -- Office of the US Army Surgeon General -> Office of the Surgeon General of the US Army
    ['031e36e7-498c-4658-9fa0-7eb4baee88e6','00dda6f8-6e01-4f15-b32d-e8d3f92f5b3d'], -- U.S. Army Surgeon General's Office -> (same)
    ['dd3dd699-8a83-4eb3-be6c-30843818e7ff','eb70e9f1-df15-48b7-9134-cf94b765eff1'], -- Oxford University -> University of Oxford
    ['c1b206a1-5d95-4370-8448-518fe8e91acc','8df06652-5be6-422a-85be-981c0f6a00de'], -- Palace of Knossos -> Minoan palace of Knossos
    ['d1aa9ea0-f7b4-48c6-9689-4e8c9033034b','ac4d34fb-3bd5-445f-92ab-8a0972f4d8c9'], -- Palantir -> Palantir Technologies
    ['975bd35e-5cfc-4d92-8c8f-38954950929c','4cc2320e-5094-462f-bc3e-781d312be666'], -- Qumran community -> Qumran community (Dead Sea Scrolls)
    ['0cbfd02a-7b4f-4261-99f3-9d6bdf251e22','4cc2320e-5094-462f-bc3e-781d312be666'], -- Qumran (Dead Sea Scrolls community) -> (same)
    ['5f27a960-09ee-4fd1-b954-db038d03acc1','cdce7675-70ba-4b1e-b418-3c486aa9f606'], -- San Carlos Apache -> San Carlos Apache Tribe
    ['d3d538e6-3f04-42c0-b9aa-0b44f8199c46','8295d5a0-50e7-4c01-8a53-1241f6a8d566'], -- Shroud of Turin Research Project -> STURP (...)
    ['20202482-4de5-4c7e-8942-6f9fca86c343','7b8397a5-f2da-4845-a58c-3948d931fc17'], -- Temple of the Feathered Serpent, Teotihuacan -> ... at Teotihuacan
    ['b8e5f19a-b2f5-48e9-aadf-76e32c2f7b59','cd8caa35-b5ec-4dbd-81a6-db8b89e09b57'], -- U.S. Air Force -> United States Air Force
    ['4d9a7c65-4615-48bd-9927-e1224237d225','6821ab17-36cb-4798-842a-40062dc87d02']  -- Vatican Observatory -> Vatican Observatory (Specola Vaticana)
  ];
  i int; loser uuid; survivor uuid; loser_name text;
begin
  for i in 1 .. array_length(pairs,1) loop
    loser := pairs[i][1]::uuid; survivor := pairs[i][2]::uuid;
    select name into loser_name from institutions where id = loser;
    if loser_name is null then
      raise notice 'skip: loser % already gone', loser; continue;
    end if;

    -- 1. fill survivor gaps from loser; keep loser name searchable
    update institutions s set
      institution_type=coalesce(s.institution_type,l.institution_type), location=coalesce(s.location,l.location),
      website_url=coalesce(s.website_url,l.website_url), digital_collection_url=coalesce(s.digital_collection_url,l.digital_collection_url),
      short_name=coalesce(s.short_name,l.short_name), sub_type=coalesce(s.sub_type,l.sub_type),
      short_bio=coalesce(s.short_bio,l.short_bio), bio=coalesce(s.bio,l.bio),
      founded_year=coalesce(s.founded_year,l.founded_year), founded_location=coalesce(s.founded_location,l.founded_location),
      founder=coalesce(s.founder,l.founder), founder_person_id=coalesce(s.founder_person_id,l.founder_person_id),
      headquarters_city=coalesce(s.headquarters_city,l.headquarters_city), headquarters_state=coalesce(s.headquarters_state,l.headquarters_state),
      headquarters_country=coalesce(s.headquarters_country,l.headquarters_country),
      dissolved_year=coalesce(s.dissolved_year,l.dissolved_year), relevance_summary=coalesce(s.relevance_summary,l.relevance_summary),
      controversy_summary=coalesce(s.controversy_summary,l.controversy_summary), transparency_tier=coalesce(s.transparency_tier,l.transparency_tier),
      wikipedia_url=coalesce(s.wikipedia_url,l.wikipedia_url), logo_url=coalesce(s.logo_url,l.logo_url),
      logo_storage_path=coalesce(s.logo_storage_path,l.logo_storage_path), photo_url=coalesce(s.photo_url,l.photo_url),
      photo_storage_path=coalesce(s.photo_storage_path,l.photo_storage_path),
      known_as=(select array(select distinct x from unnest(coalesce(s.known_as,'{}')||coalesce(l.known_as,'{}')||array[l.name]) x where x is not null and x <> s.name))
    from institutions l where s.id=survivor and l.id=loser;

    -- 2. repoint foreign keys
    -- institution_relationships (unique a,b,type; avoid self-loop + dupes)
    delete from institution_relationships where (institution_a_id=loser and institution_b_id=survivor) or (institution_a_id=survivor and institution_b_id=loser);
    delete from institution_relationships t where t.institution_a_id=loser and exists (select 1 from institution_relationships s where s.institution_a_id=survivor and s.institution_b_id=t.institution_b_id and s.relationship_type=t.relationship_type);
    update institution_relationships set institution_a_id=survivor where institution_a_id=loser;
    delete from institution_relationships t where t.institution_b_id=loser and exists (select 1 from institution_relationships s where s.institution_b_id=survivor and s.institution_a_id=t.institution_a_id and s.relationship_type=t.relationship_type);
    update institution_relationships set institution_b_id=survivor where institution_b_id=loser;
    -- institution_topics (unique institution,topic,role)
    delete from institution_topics t where t.institution_id=loser and exists (select 1 from institution_topics s where s.institution_id=survivor and s.topic_id=t.topic_id and s.role is not distinct from t.role);
    update institution_topics set institution_id=survivor where institution_id=loser;
    -- people_institutions (unique person,institution,relationship[,department])
    delete from people_institutions t where t.institution_id=loser and exists (select 1 from people_institutions s where s.institution_id=survivor and s.person_id=t.person_id and s.relationship is not distinct from t.relationship and s.department_id is not distinct from t.department_id);
    update people_institutions set institution_id=survivor where institution_id=loser;
    -- pkey-only tables: plain repoint
    update artifacts set institution_id=survivor where institution_id=loser;
    update institution_bio_sections set institution_id=survivor where institution_id=loser;
    update institution_departments set institution_id=survivor where institution_id=loser;
    update institution_events set institution_id=survivor where institution_id=loser;
    update institution_research_queue set institution_id=survivor where institution_id=loser;
    update public_discourse set institution_id=survivor where institution_id=loser;
    -- self-reference: successor pointers
    update institutions set successor_institution_id=survivor where successor_institution_id=loser;
    -- composite-unique tables: repoint non-colliding, drop the rest
    update institution_socials t set institution_id=survivor where t.institution_id=loser and not exists (select 1 from institution_socials s where s.institution_id=survivor and s.platform is not distinct from t.platform and s.url is not distinct from t.url);
    delete from institution_socials where institution_id=loser;
    update location_groups t set institution_id=survivor where t.institution_id=loser and not exists (select 1 from location_groups s where s.institution_id=survivor and s.location_id=t.location_id and s.relationship is not distinct from t.relationship);
    delete from location_groups where institution_id=loser;

    -- 3. remove the duplicate
    delete from institutions where id=loser;
    raise notice 'merged "%" into %', loser_name, survivor;
  end loop;
end $$;

commit;

-- ── verification ────────────────────────────────────────────────────────────
select count(*) as institutions_remaining from institutions;                                 -- expect 237 (was 258)
select count(*) as self_loops from institution_relationships where institution_a_id = institution_b_id;  -- expect 0
select count(*) as orphan_inst_topics from institution_topics t where not exists (select 1 from institutions i where i.id = t.institution_id);  -- expect 0
