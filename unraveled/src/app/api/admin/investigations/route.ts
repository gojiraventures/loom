import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
export async function GET(request: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const params = new URL(request.url).searchParams;
  const id = params.get('session');
  const page = Number(params.get('page') || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
    return Response.json({ error: 'Invalid page' }, { status: 400 });
  const db = createServerSupabaseClient();
  const unavailable = () => Response.json({ error: 'Investigation unavailable' }, { status: 503 });
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!id) {
    const term = (params.get('q') || '')
      .trim()
      .slice(0, 120)
      .replace(/[\\%_]/g, ' ');
    let query = db.from('research_sessions').select('id,title,topic,created_at,status', { count: 'exact' });
    if (term) query = query.ilike('topic', '%' + term + '%');
    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .order('id')
      .range((page - 1) * 12, page * 12 - 1);
    if (error || !data || count === null) return unavailable();
    return Response.json({ rows: data, total: count }, { headers });
  }
  const [jobs, claims, logs, issues] = await Promise.all([
    db
      .from('research_jobs')
      .select('*', { count: 'exact' })
      .eq('session_id', id)
      .order('created_at')
      .order('id'),
    db
      .from('agent_findings')
      .select('id,claim_text,claim_type,agent_id,sources,evidence_type', { count: 'exact' })
      .eq('session_id', id)
      .order('id')
      .range((page - 1) * 10, page * 10 - 1),
    db.from('ai_research_log').select('estimated_cost_usd,provider', { count: 'exact' }).eq('session_id', id),
    db
      .from('citation_review_queue')
      .select('id', { head: true, count: 'exact' })
      .eq('session_id', id)
      .eq('reviewed', false),
  ]);
  if (jobs.error || !jobs.data || jobs.data.length !== jobs.count) return unavailable();
  const costs = logs.error || logs.data?.length !== logs.count ? null : logs.data;
  return Response.json(
    {
      jobs: jobs.data,
      claims: claims.error ? null : claims.data,
      total: claims.error ? null : claims.count,
      issues: issues.error ? null : issues.count,
      costs,
    },
    { headers },
  );
}
