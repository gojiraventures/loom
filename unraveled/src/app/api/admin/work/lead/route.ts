import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';

export async function POST(request: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const { id } = await request.json();
  if (!id) return Response.json({ error: 'Missing brief' }, { status: 400 });
  const db = createServerSupabaseClient();
  const { data: brief } = await db.from('research_backlog').select('*')
    .eq('id', id).eq('status', 'pending').maybeSingle();
  if (!brief) return Response.json({ error: 'Brief unavailable or already handled. Refresh.' }, { status: 409 });

  // The same brief always gets the same queue ID, even on retries after a lost response.
  const { error: insertError } = await db.from('research_queue').insert({
    id: brief.id, topic: brief.topic, title: brief.title, description: brief.angle,
    research_questions: brief.research_questions ?? [],
    source_urls: Array.isArray(brief.key_sources) ? brief.key_sources.join('\n') : null,
  });
  if (insertError) {
    if (insertError.code !== '23505') return Response.json({ error: 'Could not queue this brief.' }, { status: 500 });
    const { data: existing } = await db.from('research_queue').select('topic').eq('id', id).maybeSingle();
    if (existing?.topic !== brief.topic) return Response.json({ error: 'Check the existing queue entry.' }, { status: 409 });
  }
  const { data } = await db.from('research_backlog').update({ status: 'archived' })
    .eq('id', id).eq('status', 'pending').select('id').maybeSingle();
  if (!data) return Response.json({ error: 'Already queued. Refresh to check the original brief.' }, { status: 409 });
  return Response.json({ ok: true });
}
