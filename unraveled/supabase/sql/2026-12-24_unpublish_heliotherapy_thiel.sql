-- Take down Heliotherapy and the Thiel report until they pass the publishing gate.
-- Backs up each row first; changes the published flag only (allowed under the
-- content freeze). The page returns 404 within 60 s (ISR revalidate).
-- Reversible from phase0_backup_20261223 (kind = 'unpublish_20261224_gate').
begin;

insert into phase0_backup_20261223 (kind, ref, snapshot)
select 'unpublish_20261224_gate', slug, to_jsonb(d)
from topic_dossiers d
where slug in ('heliotherapy-nobel-prize-reversal-analysis',
               'the-restrainer-and-the-mimic-peter-thiels-secret-antichrist-lectures-and-the-theology-of-silicon-valley-power')
  and published;

update topic_dossiers
set published = false, updated_at = now()
where slug in ('heliotherapy-nobel-prize-reversal-analysis',
               'the-restrainer-and-the-mimic-peter-thiels-secret-antichrist-lectures-and-the-theology-of-silicon-valley-power')
  and published
returning slug, published;

commit;
