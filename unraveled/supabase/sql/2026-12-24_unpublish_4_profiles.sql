-- Take down the 4 profiles that were rewritten and republished on 24 Dec without
-- any check. Backs up each row first; changes status only (allowed even under the
-- content freeze). Reversible from phase0_backup_20261223 (kind = 'unpublish_20261224').
begin;

insert into phase0_backup_20261223 (kind, ref, snapshot)
select 'unpublish_20261224', full_name, to_jsonb(p)
from people_cards p
where full_name in ('Klaus Schmidt', 'Brian Bauer', 'Jaak Panksepp', 'Pim van Lommel')
  and status = 'published';

update people_cards
set status = 'needs_review', updated_at = now()
where full_name in ('Klaus Schmidt', 'Brian Bauer', 'Jaak Panksepp', 'Pim van Lommel')
  and status = 'published'
returning full_name, status;

commit;
