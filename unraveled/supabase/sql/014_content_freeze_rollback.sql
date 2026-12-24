-- Removes the content freeze completely (014_content_freeze.sql). Run as the
-- postgres role. To merely lift the freeze, flip the switch instead:
--   update public.ops_switches set enabled = false, changed_at = now() where key = 'content_freeze';
begin;
drop trigger if exists content_freeze on public.topic_dossiers;
drop trigger if exists content_freeze on public.people_cards;
drop trigger if exists content_freeze on public.institution_cards;
drop trigger if exists content_freeze on public.topic_images;
drop trigger if exists content_freeze_truncate on public.topic_dossiers;
drop trigger if exists content_freeze_truncate on public.people_cards;
drop trigger if exists content_freeze_truncate on public.institution_cards;
drop trigger if exists content_freeze_truncate on public.topic_images;
drop function if exists public.enforce_content_freeze();
drop function if exists public.enforce_image_freeze();
drop function if exists public.block_truncate_when_frozen();
drop function if exists public.content_frozen();
drop table if exists public.ops_switches;
commit;
