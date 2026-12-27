-- Two tiers of removed claims (Mike, 27 Dec):
--   false       - a reliable source contradicts it. Never stated as fact again; may be described as a
--                 myth or debunked. Only Mike takes a claim out of this tier.
--   unsupported - no source backed it. May come back only when the gate confirms a cited source supports it.
-- Unsure goes to unsupported. Every row names its tier; there is no default.
alter table public.removed_claims add column if not exists tier text;
update public.removed_claims set tier = 'false' where tier is null;
alter table public.removed_claims alter column tier set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'removed_claims_tier_check') then
    alter table public.removed_claims add constraint removed_claims_tier_check check (tier in ('false', 'unsupported'));
  end if;
end $$;
-- Jobs and scripts may add rows but never change or delete them (no update/delete grant), so a claim
-- leaves the false tier only by Mike's hand.
revoke update, delete on public.removed_claims from anon, authenticated, service_role;
