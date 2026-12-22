/**
 * GET /api/admin/dossier/entities/pending
 *   Extracted people/institutions still waiting for approval, grouped by
 *   research session, for the Studio "Needs you" strip.
 *   → { pending: [{ session_id, topic, title, count, since }] }
 */
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
  const supabase = createServerSupabaseClient();
  const [{ data: people, error: peopleError }, { data: institutions, error: instError }] = await Promise.all([
    supabase.from('people').select('id, source_session_id, created_at, full_name, research_state').eq('status', 'needs_review').not('source_session_id', 'is', null),
    supabase.from('institutions').select('id, source_session_id, created_at, name, research_state').eq('status', 'needs_review').not('source_session_id', 'is', null),
  ]);

  if (peopleError || instError) return NextResponse.json({error:'Could not load profiles'}, {status:503});
  type Profile = { id: string; type: string; name: string };
  const bySession = new Map<string, { count: number; since: string; profiles: Profile[] }>();
  for (const row of [...(people ?? []), ...(institutions ?? [])]) {
    if (row.research_state === 'running') continue;
    const sid = row.source_session_id as string;
    const profile = 'full_name' in row ? { id: row.id, name: row.full_name, type: 'person' }
      : { id: row.id, name: row.name, type: 'institution' };
    const cur = bySession.get(sid);
    if (!cur) bySession.set(sid, { count: 1, since: row.created_at, profiles: [profile] });
    else {
      cur.profiles.push(profile);
      cur.count++;
      if (row.created_at < cur.since) cur.since = row.created_at;
    }
  }
  if (bySession.size === 0) return NextResponse.json({ pending: [] });

  const { data: sessions } = await supabase
    .from('research_sessions')
    .select('id, topic, title')
    .in('id', [...bySession.keys()]);

  const pending = (sessions ?? []).map((s) => ({
    session_id: s.id,
    topic: s.topic,
    title: s.title,
    ...bySession.get(s.id)!,
  }));
  return NextResponse.json({ pending });
}
