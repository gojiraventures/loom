import { references } from '../references/read';
import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
import { isQueue, type Queue } from '@/lib/admin-work';

function list(key: Queue, params: URLSearchParams) {
  const db = createServerSupabaseClient();
  const options = { count: 'exact' as const };
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const jobs = () => {
    let q = db
      .from('research_jobs')
      .select('id,session_id,status,job_type,created_at,last_error,updated_at', options);
    const type = params.get('job')?.trim().slice(0, 100);
    const session = params.get('session')?.trim();
    const age = params.get('age');
    if (type) q = q.ilike('job_type', '%' + type.replace(/[%_]/g, '\\$&') + '%');
    if (session) q = q.eq('session_id', session);
    if (age === '1' || age === '24')
      q = q.lt('updated_at', new Date(Date.now() - Number(age) * 3600000).toISOString());
    return q;
  };
  const articles = () =>
    db
      .from('topic_dossiers')
      .select('title,topic,published_at,updated_at,slug,qa:editorial_review->>status,stage:editorial_review->operator->>state', options);
  const social = () =>
    db
      .from('social_content_pieces')
      .select('id,topic,platform,status,text_content,created_at,updated_at,content_type,problem:supplementary->>post_error', options);
  switch (key) {
    case 'citations':
    case 'decisions': {
      const history = key === 'decisions';
      let q = db.from('citation_review_queue').select('*', options).eq('reviewed', history);
      if (history && params.get('range') !== 'all') q = q.gte('reviewed_at', since);
      const session = params.get('session'),
        state = params.get('resolution'),
        type = params.get('type');
      if (session) q = q.eq('session_id', session);
      if (state) q = q.eq('resolution_status', state);
      if (type) q = q.eq('citation_type', type);
      const term = (params.get('q') ?? '')
        .trim()
        .slice(0, 150)
        .replace(/[^\p{L}\p{N} .'-]/gu, ' ');
      if (term.trim())
        q = q.or(
          ['claim_text', 'citation_raw', 'resolved_title', 'agent_id', 'reviewer_note']
            .map((field) => field + '.ilike."%' + term + '%"')
            .join(','),
        );
      return q
        .order(history ? 'reviewed_at' : 'created_at', {
          ascending: !history && params.get('order') !== 'newest',
        })
        .order('id');
    }
    case 'leads':
      return db
        .from('research_backlog')
        .select('id,title,topic,angle,created_at', options)
        .eq('status', 'pending')
        .order('created_at')
        .order('id');
    case 'evidence':
      return db
        .from('research_sessions')
        .select('id,title,topic,status,created_at', options)
        .eq('status', 'pending_review')
        .order('created_at')
        .order('id');
    case 'people':
    case 'institutions':
      return db
        .from(key)
        .select(
          key === 'people'
            ? 'id,full_name,status,short_bio,extraction_notes,research_state'
            : 'id,name,status,short_bio,extraction_notes,research_state',
          options,
        )
        .in('status', ['draft', 'needs_review'])
        .order(key === 'people' ? 'full_name' : 'name')
        .order('id');
    case 'articles':
      return articles().eq('published', false).order('updated_at').order('topic');
    case 'releases':
      return articles()
        .eq('published', true)
        .gte('published_at', since)
        .order('published_at', { ascending: false })
        .order('topic');
    case 'posts':
      return social()
        .in('status', ['draft', 'approved', 'rejected'])
        .is('supplementary->>post_error', null)
        .order('created_at')
        .order('id');
    case 'delivery':
      return social()
        .not('supplementary->>post_error', 'is', null)
        .neq('status', 'published')
        .order('created_at')
        .order('id');
    case 'approvals':
      return jobs().eq('status', 'awaiting_approval').order('created_at').order('id');
    case 'failures':
      return jobs().eq('status', 'failed').order('updated_at', { ascending: false }).order('id');
    case 'jobs':
      return jobs().in('status', ['pending', 'queued', 'running']).order('created_at').order('id');
    case 'completed':
      return jobs()
        .eq('status', 'complete')
        .gte('updated_at', since)
        .order('updated_at', { ascending: false })
        .order('id');
  }
}
export async function GET(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const params = new URL(req.url).searchParams;
  const key = params.get('queue') ?? '';
  const page = Number(params.get('page') ?? 1);
  if (!isQueue(key) || !Number.isSafeInteger(page) || page < 1 || page > 1000000)
    return Response.json({ error: 'Invalid queue or page' }, { status: 400 });
  const size = params.has('preview') ? 1 : 50;
  const reference = params.get('reference');
  if (key === 'citations' && reference) {
    if (!/^[a-f0-9]{64}$/.test(reference)) return Response.json({ error: 'Invalid group' }, { status: 400 });
    try {
      const group = (await references()).find((g) => g.key === reference);
      const ids = group?.ids.slice((page - 1) * size, page * size) ?? [];
      const result = ids.length
        ? await createServerSupabaseClient()
            .from('citation_review_queue')
            .select('*')
            .in('id', ids)
            .eq('reviewed', false)
            .order('id')
        : { data: [], error: null };
      if (result.error || result.data?.length !== ids.length) throw Error();
      return Response.json(
        { rows: result.data, total: group?.ids.length ?? 0 },
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    } catch {
      return Response.json({ error: 'Group unavailable' }, { status: 503 });
    }
  }
  const { data, count, error: failure } = await list(key, params).range((page - 1) * size, page * size - 1);
  if (failure || !data || count === null) {
    console.error('Queue unavailable', key, failure?.message);
    return Response.json({ error: 'Queue unavailable' }, { status: 503 });
  }
  if (key === 'approvals' && data.length) {
    const jobs = data as unknown as {session_id: string; title?: string}[];
    const { data: sessions } = await createServerSupabaseClient().from('research_sessions')
      .select('id,title,topic').in('id', [...new Set(jobs.map(j => j.session_id))]);
    for (const job of jobs) {
      const session = sessions?.find(s => s.id === job.session_id);
      job.title = session?.title || session?.topic || 'Investigation ' + job.session_id.slice(0, 8);
    }
  }
  return Response.json({ rows: data, total: count }, { headers: { 'Cache-Control': 'private, no-store' } });
}
