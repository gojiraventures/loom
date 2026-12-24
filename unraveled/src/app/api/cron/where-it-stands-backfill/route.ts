/**
 * GET/POST /api/cron/where-it-stands-backfill — generate the neutral "Where It
 * Stands" standings for published reports that don't have them yet (Phase 4
 * rollout after the 3-report approval). Uses the same vetted, no-winner generator
 * the pipeline uses. Bounded per run (?limit=, default 8) to stay under the 300s
 * cap and cap model spend; run until none remain. CRON_SECRET-gated.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { generateWhereItStands } from '@/lib/research/where-it-stands';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const DEFAULT_PER_RUN = 8;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const limit = Math.max(1, Math.min(Number(sp.get('limit')) || DEFAULT_PER_RUN, 15));
  const supabase = createServerSupabaseClient();

  const { data: arts } = await supabase
    .from('topic_dossiers')
    .select('slug, synthesized_output')
    .eq('published', true);

  const pending = (arts ?? []).filter((a) => {
    const o = a.synthesized_output as Record<string, unknown> | null;
    return o && !o.where_it_stands && (o.advocate_case || o.skeptic_case);
  }).slice(0, limit);

  const results: { slug: string; ok: boolean; items?: number; reason?: string }[] = [];
  for (const a of pending) {
    const o = a.synthesized_output as Record<string, unknown>;
    try {
      const wis = await generateWhereItStands(
        (o.title as string) ?? (a.slug as string),
        (o.advocate_case as string) ?? '',
        (o.skeptic_case as string) ?? '',
      );
      if (!wis) { results.push({ slug: a.slug as string, ok: false, reason: 'generator returned nothing' }); continue; }
      const updated = { ...o, where_it_stands: wis };
      const { error } = await supabase.from('topic_dossiers').update({ synthesized_output: updated, updated_at: new Date().toISOString() }).eq('slug', a.slug as string);
      if (error) { results.push({ slug: a.slug as string, ok: false, reason: error.message }); continue; }
      results.push({ slug: a.slug as string, ok: true, items: wis.agreed.length + wis.disputed.length + wis.unresolved.length + wis.would_settle.length });
    } catch (err) {
      results.push({ slug: a.slug as string, ok: false, reason: err instanceof Error ? err.message : String(err) });
    }
  }

  const remaining = (arts ?? []).filter((a) => {
    const o = a.synthesized_output as Record<string, unknown> | null;
    return o && !o.where_it_stands && (o.advocate_case || o.skeptic_case);
  }).length - results.filter((r) => r.ok).length;

  return NextResponse.json({ ok: true, generated: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, remaining: Math.max(0, remaining), results });
}

export const GET = handle;
export const POST = handle;
