/**
 * GET/POST /api/cron/hero-backfill — generate house-style hero candidates for
 * published articles still on stock (Wikimedia) imagery.
 *
 * Cost-safe by design: image generation spends money, so this is OPT-IN — it does
 * nothing unless HERO_BACKFILL_PER_RUN is set to a positive number (how many
 * articles to process per run; default 0 = dormant). It only ever ADDS 'suggested'
 * candidates (never auto-features), and it skips any article that already has AI
 * candidates, so it won't regenerate the same topic on every run.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { generateHeroesForTopic } from '@/lib/media/hero-generator';
import { switchOn, PAUSED_MESSAGES } from '@/lib/ops-switches';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const AI_SOURCES = ['gemini_generated', 'openai_generated', 'grok_generated'];

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

async function run() {
  if (await switchOn('image_jobs_paused')) return { ok: true, skipped: true, reason: PAUSED_MESSAGES.image_jobs_paused };
  const perRun = Number(process.env.HERO_BACKFILL_PER_RUN ?? 0) || 0;
  if (perRun <= 0) return { ok: true, skipped: true, reason: 'HERO_BACKFILL_PER_RUN not set (>0 to enable)' };

  const supabase = createServerSupabaseClient();

  // Published topics whose featured hero is stock (Wikimedia).
  const { data: stock } = await supabase
    .from('topic_images').select('topic').eq('featured', true).eq('source', 'wikimedia');
  const stockTopics = [...new Set((stock ?? []).map((r) => r.topic as string))];
  if (stockTopics.length === 0) return { ok: true, processed: 0, remaining: 0 };

  // Only the ones that are published AND don't already have an AI candidate.
  const { data: pub } = await supabase
    .from('topic_dossiers').select('topic').eq('published', true).in('topic', stockTopics);
  const publishedStock = new Set((pub ?? []).map((r) => r.topic as string));

  const { data: withAi } = await supabase
    .from('topic_images').select('topic').in('source', AI_SOURCES).in('topic', [...publishedStock]);
  const hasAi = new Set((withAi ?? []).map((r) => r.topic as string));

  const queue = [...publishedStock].filter((t) => !hasAi.has(t));
  const batch = queue.slice(0, perRun);

  const results: { topic: string; generated: number; errors: string[] }[] = [];
  for (const topic of batch) {
    const r = await generateHeroesForTopic(supabase, topic);
    results.push({ topic, generated: r.generated, errors: r.error ? [r.error, ...r.errors] : r.errors });
  }

  return { ok: true, processed: results.length, remaining: Math.max(0, queue.length - batch.length), results };
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await run());
}
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await run());
}
