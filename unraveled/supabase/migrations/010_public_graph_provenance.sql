-- Phase 6a — gate the public graph by edge provenance, and expose the columns
-- the public labels (6b) will need.
--
-- Today people_connections and institution_connections expose NO provenance and
-- have NO filter, so /api/graph and the public profile pages would show queued /
-- unconfirmed edges. This rewrites both views to:
--   1. return only approved edges (review_state = 'approved'); legacy
--      hand-authored edges already default to 'approved' (migration 009), so
--      they stay — only pipeline 'proposed'/'rejected' drop out; and
--   2. expose epistemic_status, confidence, evidence (appended at the end, so
--      CREATE OR REPLACE keeps the existing column order) for the 6b labels.
--
-- Direct people_institutions reads (not routed through a view) are gated in code
-- with .eq('review_state','approved'): /api/graph, getPersonInstitutions,
-- getPeopleAtInstitution.
--
-- Additive and idempotent. Apply with:
--   psql "$(cat supabase/.temp/pooler-url)" -f supabase/migrations/010_public_graph_provenance.sql

create or replace view people_connections as
  select r.id,
    r.person_a_id as source_id, pa.full_name as source_name, pa.slug as source_slug,
    r.person_b_id as target_id, pb.full_name as target_name, pb.slug as target_slug,
    r.relationship_type, r.description, r.strength, r.bidirectional, r.start_year, r.end_year,
    r.epistemic_status, r.confidence, r.evidence
  from people_relationships r
    join people pa on pa.id = r.person_a_id
    join people pb on pb.id = r.person_b_id
  where r.review_state = 'approved'
union all
  select r.id,
    r.person_b_id as source_id, pb.full_name as source_name, pb.slug as source_slug,
    r.person_a_id as target_id, pa.full_name as target_name, pa.slug as target_slug,
    r.relationship_type, r.description, r.strength, r.bidirectional, r.start_year, r.end_year,
    r.epistemic_status, r.confidence, r.evidence
  from people_relationships r
    join people pa on pa.id = r.person_a_id
    join people pb on pb.id = r.person_b_id
  where r.bidirectional = true and r.review_state = 'approved';

create or replace view institution_connections as
  select ir.id,
    ir.institution_a_id as source_id, ia.name as source_name, ia.slug as source_slug,
    ir.institution_b_id as target_id, ib.name as target_name, ib.slug as target_slug,
    ir.relationship_type, ir.description, ir.covert, ir.declassified, ir.start_year, ir.end_year,
    ir.epistemic_status, ir.confidence, ir.evidence
  from institution_relationships ir
    join institutions ia on ia.id = ir.institution_a_id
    join institutions ib on ib.id = ir.institution_b_id
  where ir.review_state = 'approved';
