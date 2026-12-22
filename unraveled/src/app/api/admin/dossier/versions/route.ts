import { articleRevision } from '@/lib/article-revision';
import { archiveList, readArchive, checkpoint } from '@/app/api/admin/dossier/archive';
import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';

export async function GET(request: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const topic = params.get('topic');
  const id = params.get('id');
  if (!topic || !topic.trim() || (id !== null && !/^(?:edit-[a-f0-9]{64}|[a-z0-9-]{1,64})$/i.test(id)))
    return Response.json({ error: 'Invalid version request' }, { status: 400 });
  const db = createServerSupabaseClient();
  const headers = { 'Cache-Control': 'private, no-store' };
  const unavailable = () => Response.json({ error: 'Version history unavailable' }, { status: 503 });
  if (id?.startsWith('edit-')) {
    try {
      const article = await readArchive(db, topic, id.slice(5));
      return Response.json({ article }, { headers });
    } catch {
      return unavailable();
    }
  }
  if (id) {
    const { data, error } = await db
      .from('dossier_versions')
      .select('section_snapshot')
      .eq('topic', topic)
      .eq('id', id)
      .maybeSingle();
    if (error) return unavailable();
    if (!data) return Response.json({ error: 'Version not found' }, { status: 404 });
    if (!data.section_snapshot) return unavailable();
    return Response.json({ snapshot: data.section_snapshot }, { headers });
  }
  const {
    data,
    error: failure,
    count,
  } = await db
    .from('dossier_versions')
    .select('id,version_number,created_at,change_summary,session_id', { count: 'exact' })
    .eq('topic', topic)
    .order('version_number', { ascending: false });
  if (failure || !data || data.length !== count) return unavailable();
  try {
    const edits = await archiveList(db, topic);
    return Response.json(
      { versions: [...edits, ...data].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)) },
      { headers },
    );
  } catch {
    return Response.json({ versions: data, archiveUnavailable: true }, { headers });
  }
}

export async function POST(request: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const body = await request.json().catch(() => null);
  if (typeof body?.topic !== 'string' || typeof body.revision !== 'string')
    return Response.json({ error: 'Topic and revision required.' }, { status: 400 });
  const db = createServerSupabaseClient();
  const { data, error: loadError } = await db
    .from('topic_dossiers')
    .select('*')
    .eq('topic', body.topic)
    .single();
  if (loadError || !data)
    return Response.json({ error: 'Could not load the current article.' }, { status: 503 });
  if (articleRevision(data) !== body.revision)
    return Response.json({ error: 'Article changed. Reload to save the current version.' }, { status: 409 });
  try {
    const id = await checkpoint(db, data);
    return Response.json({ id: 'edit-' + id });
  } catch {
    return Response.json({ error: 'Checkpoint was not confirmed. Retry.' }, { status: 503 });
  }
}
