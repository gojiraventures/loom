-- 018: a signed-in user may edit only their own name, username and picture (Mike, 26 Dec). Before
-- this, the "update own profile" rule let anyone set their own role (paid, admin), subscription
-- status and expiry, Stripe customer id, promo fields and even unban themselves. Payments
-- (stripe-webhook, upgrade_to_paid, expire_subscriptions), promo codes, bans and signup
-- (handle_new_user) all write with the server's key or as the database owner, so they are unaffected.
revoke update on public.profiles from anon, authenticated;
grant update (username, display_name, avatar_url) on public.profiles to authenticated;
