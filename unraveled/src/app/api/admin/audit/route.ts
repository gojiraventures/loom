import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
import { audit, type Input } from './model';
export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;
  const db = createServerSupabaseClient();
  async function read<K extends keyof Input>(key: K, table: string, columns: string) {
    const rows: unknown[] = [];
    for (let start = 0; ; start += 500) {
      let q = db
        .from(table)
        .select(columns, { count: 'exact' })
        .order(key === 'articles' ? 'topic' : 'id');
      if (key === 'issues') q = q.eq('reviewed', false);
      const { data, error, count } = await q.range(start, start + 499);
      if (error || !data || count === null) throw Error(table);
      rows.push(...data);
      if (rows.length === count) return rows as Input[K];
      if (data.length !== 500 || rows.length > count) throw Error(table);
    }
  }
  try {
    const [sessions, jobs, issues, articles, posts, images, people, orgs, logs] = await Promise.all([
      read('sessions', 'research_sessions', 'id,topic,status,created_at'),
      read(
        'jobs',
        'research_jobs',
        'id,session_id,status,job_type,section_key,reviewer_agent_id,agent_id,updated_at,run_after_job_ids,last_error,param_agent:params->>agent_id,param_section:params->>section_key,param_reviewer:params->>reviewer_agent_id',
      ),
      read('issues', 'citation_review_queue', 'id,session_id,resolution_status,citation_type'),
      read(
        'articles',
        'topic_dossiers',
        'topic,title,published,slug,updated_at,stage:editorial_review->operator->>state,quality:editorial_review->>status',
      ),
      read(
        'posts',
        'social_content_pieces',
        'id,topic,status,scheduled_at,problem:supplementary->>post_error',
      ),
      read('images', 'topic_images', 'topic,id,status,featured,source'),
      read('profiles', 'people', 'id,name:full_name,status,slug,short_bio'),
      read('profiles', 'institutions', 'id,name,status,slug,short_bio'),
      read('logs', 'ai_research_log', 'id,session_id,estimated_cost_usd'),
    ]);
    const profiles: Input['profiles'] = [
      ...people.map((p) => ({ ...p, kind: 'person' as const })),
      ...orgs.map((p) => ({ ...p, kind: 'institution' as const })),
    ];
    return Response.json(
      audit({ sessions, jobs, issues, articles, posts, images, profiles, logs }, Date.now()),
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (e) {
    console.error('Admin audit unavailable', e);
    return Response.json({ error: 'Audit unavailable' }, { status: 503 });
  }
}
