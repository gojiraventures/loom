-- Knowledge-graph edges become first-class, reviewable claims.
--
-- Until now a relationship edge was just (endpoint, endpoint, type) with an
-- optional description/strength, hand-authored one entity at a time. There was
-- no record of WHAT supports the edge, WHETHER it is established or merely
-- alleged, HOW sure we are, or whether a human has signed off. This migration
-- adds that provenance so the pipeline can PROPOSE edges and an operator can
-- review/approve them, and so the public product can show "documented" ties
-- plainly while labeling "suspected / disputed" ties as reported + unconfirmed.
--
-- Additive and idempotent. Existing hand-authored edges are preserved as
-- documented + approved (a human made them), so nothing on the live site
-- changes when this is applied.
--
-- Columns:
--   evidence         array of { finding_id, source_url, quote } backing the edge
--   epistemic_status documented | suspected | disputed  (is it established fact?)
--   confidence       0..1, how strongly the evidence supports the edge existing
--                    as described (extraction/source-reading certainty; distinct
--                    from epistemic_status). Null = legacy, never measured.
--   review_state     proposed | approved | rejected  (has a human/auto disposed?)
--   auto_approved    true when the auto-approve path (not a human) approved it;
--                    powers the "Recently auto-approved" audit lane.
--   proposed_by      research session/run id that proposed the edge (null = human)
--   reviewed_by      operator email, or 'auto', when disposed
--   reviewed_at      when disposed
--
-- NOTE on scope: these three are the base relationship tables. `people_connections`
-- is a VIEW over `people_relationships` and is updated in the phase that reads
-- these fields, not here. Before applying to the live project, confirm each
-- target is a base table (not a view) — adjust if the live schema differs.

alter table people_relationships
  add column if not exists evidence jsonb not null default '[]'::jsonb,
  add column if not exists epistemic_status text not null default 'documented'
    check (epistemic_status in ('documented', 'suspected', 'disputed')),
  add column if not exists confidence numeric
    check (confidence is null or (confidence >= 0 and confidence <= 1)),
  add column if not exists review_state text not null default 'approved'
    check (review_state in ('proposed', 'approved', 'rejected')),
  add column if not exists auto_approved boolean not null default false,
  add column if not exists proposed_by text,
  add column if not exists reviewed_by text,
  add column if not exists reviewed_at timestamptz;

alter table institution_relationships
  add column if not exists evidence jsonb not null default '[]'::jsonb,
  add column if not exists epistemic_status text not null default 'documented'
    check (epistemic_status in ('documented', 'suspected', 'disputed')),
  add column if not exists confidence numeric
    check (confidence is null or (confidence >= 0 and confidence <= 1)),
  add column if not exists review_state text not null default 'approved'
    check (review_state in ('proposed', 'approved', 'rejected')),
  add column if not exists auto_approved boolean not null default false,
  add column if not exists proposed_by text,
  add column if not exists reviewed_by text,
  add column if not exists reviewed_at timestamptz;

alter table people_institutions
  add column if not exists evidence jsonb not null default '[]'::jsonb,
  add column if not exists epistemic_status text not null default 'documented'
    check (epistemic_status in ('documented', 'suspected', 'disputed')),
  add column if not exists confidence numeric
    check (confidence is null or (confidence >= 0 and confidence <= 1)),
  add column if not exists review_state text not null default 'approved'
    check (review_state in ('proposed', 'approved', 'rejected')),
  add column if not exists auto_approved boolean not null default false,
  add column if not exists proposed_by text,
  add column if not exists reviewed_by text,
  add column if not exists reviewed_at timestamptz;

-- Queue lookups: find edges awaiting review, and the recently auto-approved
-- audit lane, without scanning the whole table.
create index if not exists people_relationships_review_state_idx
  on people_relationships (review_state);
create index if not exists institution_relationships_review_state_idx
  on institution_relationships (review_state);
create index if not exists people_institutions_review_state_idx
  on people_institutions (review_state);
