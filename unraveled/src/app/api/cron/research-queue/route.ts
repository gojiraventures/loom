/**
 * POST /api/cron/research-queue
 *
 * Runs every 2 minutes via Vercel Cron. Launches the next queued research
 * topic on the v2 job pipeline (launchResearchSession, same as Studio) and
 * tracks it; the job tick runs the work, including the QA rounds.
 *
 * State machine per tick:
 *   No running item               → launch the next queued item
 *   running, session=complete     → mark queue item complete
 *   running, session=failed       → mark queue item failed
 *   running, session=in-progress  → wait for next tick
 *   running, started >3h ago      → timeout, mark failed
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { switchOn, PAUSED_MESSAGES } from '@/lib/ops-switches';
import { getSession } from '@/lib/research/storage/sessions';
import { launchResearchSession, TopicHeldError } from '@/lib/research/launch';

export const maxDuration = 300;

interface QueueItem {
  id: string;
  topic: string;
  title: string;
  research_questions: string[];
  description: string | null;
  source_urls: string | null;
  status: string;
  session_id: string | null;
  error_detail: string | null;
  started_at: string | null;
}

async function updateQueue(
  id: string,
  patch: Record<string, unknown>,
) {
  const supabase = createServerSupabaseClient();
  await supabase.from('research_queue').update(patch).eq('id', id);
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (await switchOn('research_queue_paused')) {
    return NextResponse.json({ ok: true, skipped: PAUSED_MESSAGES.research_queue_paused }, { status: 423 });
  }

  const supabase = createServerSupabaseClient();

  // Check for a currently running queue item
  const { data: runningData } = await supabase
    .from('research_queue')
    .select('*')
    .eq('status', 'running')
    .order('started_at', { ascending: true })
    .limit(1)
    .single();

  const running = runningData as QueueItem | null;

  if (running) {
    // Timeout guard: if running for >45 minutes something went wrong
    if (running.started_at) {
      const ageMs = Date.now() - new Date(running.started_at).getTime();
      if (ageMs > 3 * 60 * 60 * 1000) {
        await updateQueue(running.id, {
          status: 'failed',
          error_detail: 'Timed out after 3 hours',
          completed_at: new Date().toISOString(),
        });
        console.log(`[research-queue] Queue item ${running.id} timed out`);
        return NextResponse.json({ action: 'timed_out', queue_id: running.id });
      }
    }

    if (!running.session_id) {
      await updateQueue(running.id, { status: 'failed', error_detail: 'Orphaned — no session_id', completed_at: new Date().toISOString() });
      return NextResponse.json({ action: 'reset_orphan' });
    }

    const session = await getSession(running.session_id);
    if (!session) {
      await updateQueue(running.id, { status: 'failed', error_detail: 'Session not found', completed_at: new Date().toISOString() });
      return NextResponse.json({ action: 'session_missing' });
    }

    if (session.status === 'complete') {
      await updateQueue(running.id, { status: 'complete', completed_at: new Date().toISOString() });
      return NextResponse.json({ action: 'marked_complete', session_id: running.session_id });
    }

    if (session.status === 'failed') {
      const errLog = session.error_log;
      const lastErr = errLog.length > 0 ? errLog[errLog.length - 1] : 'Pipeline failed';
      await updateQueue(running.id, { status: 'failed', error_detail: lastErr, completed_at: new Date().toISOString() });
      return NextResponse.json({ action: 'marked_failed', session_id: running.session_id });
    }

    // Still running — the job tick drives every phase
    return NextResponse.json({ action: 'waiting', session_status: session.status });
  }

  // No running item — pick the next queued one
  const { data: nextData } = await supabase
    .from('research_queue')
    .select('*')
    .eq('status', 'queued')
    .order('priority', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(1)
    .single();

  const next = nextData as QueueItem | null;

  if (!next) {
    return NextResponse.json({ action: 'queue_empty' });
  }

  // Launch on the v2 pipeline (same stages, checks and QA as Studio launches)
  let launched: { session_id: string; agent_count: number };
  try {
    launched = await launchResearchSession({
      topic: next.topic,
      title: next.title,
      research_questions: next.research_questions,
      description: next.description ?? undefined,
      source_urls: next.source_urls ?? undefined,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await updateQueue(next.id, { status: 'failed', error_detail: msg, completed_at: new Date().toISOString() });
    if (err instanceof TopicHeldError) return NextResponse.json({ action: 'held', reason: err.reason, duplicate_of: err.duplicateOf });
    return NextResponse.json({ action: 'launch_failed', error: msg }, { status: 500 });
  }

  await updateQueue(next.id, {
    status: 'running',
    session_id: launched.session_id,
    started_at: new Date().toISOString(),
  });

  return NextResponse.json({ action: 'launched', session_id: launched.session_id, agents: launched.agent_count, topic: next.topic });
}

// Allow manual trigger from admin without cron header (GET only for convenience)
export async function GET(req: NextRequest) {
  return POST(req);
}
