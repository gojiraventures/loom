import { createServerSupabaseClient } from '@/lib/supabase';
import { groupReferences, type Reference } from './group';
export async function references() {
  const db = createServerSupabaseClient();
  const drafts = await db.from('topic_dossiers').select('topic', { count: 'exact' }).eq('published', false);
  if (drafts.error || drafts.data.length !== drafts.count) throw Error();
  if (!drafts.data.length) return [];
  const sessions = await db
    .from('research_sessions')
    .select('id,topic', { count: 'exact' })
    .eq('status', 'complete')
    .in(
      'topic',
      drafts.data.map((d) => d.topic),
    )
    .order('created_at')
    .order('id');
  if (sessions.error || sessions.data.length !== sessions.count) throw Error();
  const ids = Array.from(new Map(sessions.data.map((s) => [s.topic, s.id])).values());
  if (!ids.length) return [];
  const rows: Reference[] = [];
  for (let i = 0; ; i += 500) {
    const { data, count, error } = await db
      .from('citation_review_queue')
      .select('id,session_id,citation_type,citation_raw', { count: 'exact' })
      .eq('reviewed', false)
      .in('session_id', ids)
      .order('id')
      .range(i, i + 499);
    if (error || count === null) throw Error();
    rows.push(...data);
    if (rows.length === count) break;
    if (data.length !== 500 || rows.length > count) throw Error();
  }
  if (new Set(rows.map((r) => r.id)).size !== rows.length) throw Error();
  return groupReferences(rows);
}
