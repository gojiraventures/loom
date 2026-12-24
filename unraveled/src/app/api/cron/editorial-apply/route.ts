/**
 * GET/POST /api/cron/editorial-apply — apply pending editorial flags semantically.
 *
 * Each run processes the published articles with the MOST pending flags (default
 * 4/run, override ?limit=), editing each flagged field by meaning and marking the
 * flags resolved. As flags clear, later runs pick up the next backlog. Bounded by
 * the 300s function cap; run it a few times (or let the schedule chew through) to
 * clear the whole backlog. CRON_SECRET-gated.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { switchOn, PAUSED_MESSAGES } from '@/lib/ops-switches';
import { applyFlagsSemantic, repairPollutedFields } from '@/lib/research/editorial/apply-flags-semantic';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const DEFAULT_PER_RUN = 4;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

function countPending(review: unknown): number {
  const flags = (review as { flags?: { status?: string }[] } | null)?.flags;
  return Array.isArray(flags) ? flags.filter((f) => f.status === 'pending').length : 0;
}

async function run(limit: number, onlyTopic: string | null) {
  const supabase = createServerSupabaseClient();

  let queue: string[];
  if (onlyTopic) {
    queue = [onlyTopic];
  } else {
    const { data: arts } = await supabase
      .from('topic_dossiers').select('topic, editorial_review').eq('published', true);
    queue = (arts ?? [])
      .map((a) => ({ topic: a.topic as string, pending: countPending(a.editorial_review) }))
      .filter((x) => x.pending > 0)
      .sort((a, b) => b.pending - a.pending)
      .slice(0, limit)
      .map((x) => x.topic);
  }

  const results = [];
  for (const topic of queue) results.push(await applyFlagsSemantic(supabase, topic));

  const applied = results.reduce((s, r) => s + r.applied, 0);
  const remainingArticles = onlyTopic ? 0 : await (async () => {
    const { data } = await supabase.from('topic_dossiers').select('editorial_review').eq('published', true);
    return (data ?? []).filter((a) => countPending(a.editorial_review) > 0).length;
  })();

  return { ok: true, articles_processed: results.length, flags_applied: applied, articles_with_pending_remaining: remainingArticles, results };
}

async function repairAll() {
  const supabase = createServerSupabaseClient();
  const { data } = await supabase.from('topic_dossiers').select('topic').eq('published', true);
  const results = [];
  let total = 0;
  for (const a of data ?? []) {
    const r = await repairPollutedFields(supabase, a.topic as string);
    if (r.fixed > 0) { results.push(r); total += r.fixed; }
  }
  return { ok: true, repaired_fields: total, articles: results };
}

/** Off for good: see src/lib/gate/tools-off.test.ts. Repairs go through the publishing gate. */
const DISABLED = 'Disabled on 24 Dec 2026: automated flag fixes pasted editor instructions into live reports. Repairs now go through the publishing gate.';

async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (DISABLED) return NextResponse.json({ error: DISABLED }, { status: 410 });
  if (await switchOn('content_freeze')) return NextResponse.json({ ok: true, skipped: PAUSED_MESSAGES.content_freeze }, { status: 423 });
  const sp = new URL(req.url).searchParams;
  // ?repair=1 strips leaked editor commentary from content (pure regex, no model calls).
  if (sp.get('repair') === '1') return NextResponse.json(await repairAll());
  const limit = Math.min(Math.max(Number(sp.get('limit')) || DEFAULT_PER_RUN, 1), 10);
  return NextResponse.json(await run(limit, sp.get('topic')));
}

export const GET = handle;
export const POST = handle;
