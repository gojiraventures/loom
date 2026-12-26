import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

// The real profiles table, rules and functions as they stand in production (read 26 Dec), then 018.
describe('018 profiles: users cannot give themselves paid or admin', () => {
  let db: PGlite;
  const ME = '11111111-1111-1111-1111-111111111111';
  async function as<T>(role: 'user' | 'service', sql: string) {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [role === 'user' ? JSON.stringify({ sub: ME, role: 'authenticated' }) : JSON.stringify({ role: 'service_role' })]);
    await db.exec(`set role ${role === 'user' ? 'authenticated' : 'service_role'}`);
    try { return (await db.query<T>(sql)).rows; } finally { await db.exec('reset role'); }
  }
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create schema auth; create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
      grant usage on schema public, auth to anon, authenticated, service_role; grant execute on function auth.uid() to public;
      create table public.profiles (id uuid primary key, username text, display_name text, avatar_url text, role text default 'registered',
        subscription_status text, subscription_expires_at timestamptz, stripe_customer_id text, banned boolean default false,
        created_at timestamptz default now(), promo_expires_at timestamptz, redeemed_promo_code text);
      alter table public.profiles enable row level security;
      create policy "read own profile" on public.profiles for select to public using (auth.uid() = id);
      create policy "update own profile" on public.profiles for update to public using (auth.uid() = id);
      grant all on public.profiles to anon, authenticated, service_role;
      create function public.handle_new_user() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
      begin insert into public.profiles (id, display_name, avatar_url) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email), new.raw_user_meta_data->>'avatar_url') on conflict (id) do nothing; return new; end $$;
      create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
      create function public.upgrade_to_paid(user_uuid uuid, expires timestamptz) returns void language sql security definer set search_path to 'public', 'pg_temp' as $$
        update public.profiles set role = 'paid', subscription_status = 'active', subscription_expires_at = expires where id = user_uuid $$;
      insert into auth.users (id, email) values ('${ME}', 'someone@example.com');`);
    await db.exec(readFileSync(join(__dirname, '018_profiles_lockdown.sql'), 'utf8'));
  });
  it('signup still makes the profile', async () => {
    expect(await as('service', `select role from public.profiles where id = '${ME}'`)).toEqual([{ role: 'registered' }]);
  });
  it.each(['role', 'subscription_status', 'subscription_expires_at', 'stripe_customer_id', 'banned', 'promo_expires_at', 'redeemed_promo_code'])('a user cannot change their own %s', async (col) => {
    const val = col === 'banned' ? 'false' : col.endsWith('_at') ? `now() + interval '10 years'` : `'admin'`;
    await expect(as('user', `update public.profiles set ${col} = ${val} where id = '${ME}'`)).rejects.toThrow(/permission denied/);
  });
  it('a user can still edit their name, username and picture', async () => {
    await as('user', `update public.profiles set display_name = 'New name', username = 'newname', avatar_url = 'https://x/y.png' where id = '${ME}'`);
    expect(await as('user', `select display_name, username from public.profiles where id = '${ME}'`)).toEqual([{ display_name: 'New name', username: 'newname' }]);
  });
  it('payments, promo codes and bans (the server key) still work', async () => {
    await as('service', `select public.upgrade_to_paid('${ME}', now() + interval '30 days')`);
    await as('service', `update public.profiles set stripe_customer_id = 'cus_1', banned = false, promo_expires_at = now() where id = '${ME}'`);
    expect(await as('service', `select role, stripe_customer_id from public.profiles where id = '${ME}'`)).toEqual([{ role: 'paid', stripe_customer_id: 'cus_1' }]);
  });
});
