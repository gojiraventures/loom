import { saveArticle } from '@/app/api/admin/dossier/archive';
import { articleRevision } from '@/lib/article-revision';
import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
import { canDecide } from '@/lib/admin-work';
export async function POST(request: Request) {
  const { error, user } = await requireAdmin();
  if (error) return error;
  const { topic, state, note, revision } = await request.json().catch(() => ({}));
  const conflict = () =>
    Response.json({ error: 'This article changed. Reload and review the latest version.' }, { status: 409 });
  if (!topic || !revision || typeof note !== 'string' || note.length > 2000) return conflict();
  const db = createServerSupabaseClient();
  const { data } = await db
    .from('topic_dossiers')
    .select('*')
    .eq('topic', topic)
    .eq('published', false)
    .single();
  if (!data || articleRevision(data) !== revision) return conflict();
  const review = data.editorial_review ?? {};
  const current = review.operator?.revision === revision ? review.operator.state : 'draft';
  if (!canDecide(current, state, note, review.status === 'passed' && !!data.synthesized_output))
    return Response.json({ error: 'Check review status, reason and QA before continuing.' }, { status: 422 });
  const now = new Date().toISOString();
  const operator = { state, note: note.trim(), actor: user?.id, revision, decidedAt: now };
  const { error: failure } = await saveArticle(db, data, {
    editorial_review: { ...review, operator, decisions: [...(review.decisions ?? []), operator] },
  });
  if (failure) return Response.json({ error: failure.message }, { status: failure.status });
  return Response.json({ ok: true });
}
