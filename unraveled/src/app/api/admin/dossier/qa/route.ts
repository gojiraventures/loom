/**
 * POST /api/admin/dossier/qa   { topic }
 *
 * Runs one round of the dossier QA loop (check, fix, re-check) in the
 * background. The verdict is saved to editorial_review (status 'passed' or
 * 'pending_review'); publishing requires 'passed'. Click again for another
 * round. Progress shows as editorial_review.status === 'running'.
 */
import { after, NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { runDossierQa } from '@/lib/research/qa/dossier-qa';

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const { topic } = await req.json().catch(() => ({})) as { topic?: string };
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { data: d } = await supabase.from('topic_dossiers').select('editorial_review').eq('topic', topic).maybeSingle();
  if (!d) return NextResponse.json({ error: 'Dossier not found' }, { status: 404 });
  const review = (d.editorial_review ?? {}) as Record<string, unknown>;
  const startedAt = review.started_at ? new Date(review.started_at as string).getTime() : 0;
  if (review.status === 'running' && Date.now() - startedAt < 6 * 60_000) {
    return NextResponse.json({ ok: true, status: 'running' });
  }

  await supabase.from('topic_dossiers')
    .update({ editorial_review: { ...review, status: 'running', started_at: new Date().toISOString() } })
    .eq('topic', topic);

  after(async () => {
    try {
      await runDossierQa(topic, { maxRounds: 1 });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await supabase.from('topic_dossiers')
        .update({ editorial_review: { ...review, status: 'error', error: message, reviewed_at: new Date().toISOString() } })
        .eq('topic', topic);
    }
  });
  return NextResponse.json({ ok: true, status: 'running' });
}
