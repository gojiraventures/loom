-- Hand-picked companion articles. RelatedResearch shows these first (in both
-- directions), ahead of the automatic tradition-overlap matches.
alter table topic_dossiers
  add column if not exists related_slugs text[] not null default '{}';
