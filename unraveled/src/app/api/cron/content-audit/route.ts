/**
 * GET/POST /api/cron/content-audit — nightly (vercel.json).
 *
 * Keeps live articles honest after publication:
 *   1. Every live article gets the deterministic checks (truncation, pipeline
 *      internals, self-reference, citations); any high-severity failure
 *      queues the QA loop for it.
 *   2. The live articles least recently verified (or never passed) get a full
 *      QA loop, a few per night, so every article is re-fact-checked in rotation.
 * A live article whose QA loop ends in FAIL is taken offline by the
 * quality_check handler and surfaces in Studio.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { createJobs } from '@/lib/research/storage/jobs';
import { deterministicIssues } from '@/lib/research/qa/dossier-qa';
import { QA_MAX_ROUNDS } from '@/lib/research/jobs/handlers/quality-check';
import type { SynthesizedOutput } from '@/lib/research/types';

export const maxDuration = 120;
const ROTATION_PER_NIGHT = 3;

export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const supabase = createServerSupabaseClient();

  const { data: live } = await supabase
    .from('topic_dossiers')
    .select('topic, title, synthesized_output, quick_brief, driving_question, editorial_review')
    .eq('published', true);

  const { data: active } = await supabase
    .from('research_jobs')
    .select('topic')
    .eq('job_type', 'quality_check')
    .in('status', ['pending', 'running']);
  const busy = new Set((active ?? []).map((j) => j.topic));

  const toCheck = new Map<string, string>(); // topic → reason
  for (const d of live ?? []) {
    if (!d.synthesized_output || busy.has(d.topic)) continue;
    const high = deterministicIssues({
      synthesized_output: d.synthesized_output as SynthesizedOutput,
      quick_brief: d.quick_brief,
      driving_question: d.driving_question,
    }).filter((i) => i.severity === 'high');
    if (high.length) toCheck.set(d.topic, `hard checks: ${[...new Set(high.map((i) => i.kind))].join(', ')}`);
  }

  // Rotation: never-passed first, then oldest verification
  const reviewedAt = (d: { editorial_review: unknown }) => {
    const r = d.editorial_review as { status?: string; reviewed_at?: string } | null;
    return r?.status === 'passed' && r.reviewed_at ? new Date(r.reviewed_at).getTime() : 0;
  };
  const rotation = (live ?? [])
    .filter((d) => d.synthesized_output && !busy.has(d.topic) && !toCheck.has(d.topic))
    .sort((a, b) => reviewedAt(a) - reviewedAt(b))
    .slice(0, ROTATION_PER_NIGHT);
  for (const d of rotation) toCheck.set(d.topic, reviewedAt(d) ? 'rotation re-check' : 'never verified');

  const queued: { topic: string; reason: string }[] = [];
  for (const [topic, reason] of toCheck) {
    const { data: session } = await supabase
      .from('research_sessions').select('id').eq('topic', topic)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (!session) continue;
    await createJobs([{ session_id: session.id, topic, job_type: 'quality_check', params: { topic, round: 1, max_rounds: QA_MAX_ROUNDS, audit: true }, priority: 120 }]);
    queued.push({ topic, reason });
  }

  return NextResponse.json({ live: live?.length ?? 0, queued });
}

export async function GET(req: NextRequest) {
  return POST(req);
}
