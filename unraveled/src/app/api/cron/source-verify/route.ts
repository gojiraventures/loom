/**
 * GET/POST /api/cron/source-verify — audit report citations (Phase 3).
 *
 * For each published report it checks every citation in `sources` for (1) a
 * resolving URL and (2) whether the page actually corresponds to the cited work
 * (the "guessed link" catcher — e.g. Genesis 6:1-4 pointing at the Genesis album).
 * Results are upserted into `source_checks`; this route NEVER edits report
 * content — a human/SQL fixes flagged URLs.
 *
 * Bounded per run (SOURCE_VERIFY_PER_RUN reports, default 3) to stay under the
 * 300s cap and cap model spend. ?topic=<slug> audits one report. ?flags=1 skips
 * re-checking and just returns the current flagged rows. CRON_SECRET-gated.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { verifySources, type SourceCitation } from '@/lib/research/integrity/source-verify';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const DEFAULT_PER_RUN = 3;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

type Supa = ReturnType<typeof createServerSupabaseClient>;

async function auditReport(supabase: Supa, slug: string, sources: SourceCitation[]): Promise<{ slug: string; checked: number; dead: number; mismatch: number }> {
  const checks = await verifySources(sources);
  let dead = 0, mismatch = 0;
  const rows = checks.map((c, i) => {
    if (c.resolution === 'dead') dead++;
    if (c.target_match === 'mismatch') mismatch++;
    return {
      topic_slug: slug, source_index: i, url: c.url || null,
      citation_title: sources[i]?.title ?? null,
      status: c.status, resolution: c.resolution, target_match: c.target_match,
      page_title: c.page_title, reason: c.reason, checked_at: new Date().toISOString(),
    };
  });
  if (rows.length) {
    await supabase.from('source_checks').upsert(rows, { onConflict: 'topic_slug,source_index' });
  }
  return { slug, checked: checks.length, dead, mismatch };
}

async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const supabase = createServerSupabaseClient();

  // ?flags=1 — just report what's already been flagged, no network/model work.
  if (sp.get('flags') === '1') {
    const { data } = await supabase.from('source_checks')
      .select('topic_slug, source_index, url, citation_title, resolution, target_match, page_title, reason')
      .or('resolution.eq.dead,target_match.eq.mismatch')
      .order('topic_slug');
    return NextResponse.json({ ok: true, flagged: data ?? [] });
  }

  const onlyTopic = sp.get('topic');
  const perRun = Math.max(1, Math.min(Number(sp.get('limit')) || DEFAULT_PER_RUN, 10));

  // Pick reports: a named one, else the least-recently-checked published reports.
  let reports: { slug: string; sources: SourceCitation[] }[];
  if (onlyTopic) {
    const { data } = await supabase.from('topic_dossiers').select('slug, synthesized_output').eq('slug', onlyTopic).single();
    reports = data ? [{ slug: data.slug as string, sources: ((data.synthesized_output as { sources?: SourceCitation[] })?.sources) ?? [] }] : [];
  } else {
    const { data: arts } = await supabase.from('topic_dossiers').select('slug, synthesized_output').eq('published', true);
    const { data: checked } = await supabase.from('source_checks').select('topic_slug, checked_at');
    const lastChecked = new Map<string, number>();
    for (const c of checked ?? []) {
      const t = new Date(c.checked_at as string).getTime();
      lastChecked.set(c.topic_slug as string, Math.max(lastChecked.get(c.topic_slug as string) ?? 0, t));
    }
    reports = (arts ?? [])
      .map((a) => ({ slug: a.slug as string, sources: ((a.synthesized_output as { sources?: SourceCitation[] })?.sources) ?? [], last: lastChecked.get(a.slug as string) ?? 0 }))
      .filter((r) => r.sources.length > 0)
      .sort((a, b) => a.last - b.last) // never-checked (0) first, then oldest
      .slice(0, perRun)
      .map(({ slug, sources }) => ({ slug, sources }));
  }

  const results = [];
  for (const r of reports) results.push(await auditReport(supabase, r.slug, r.sources));

  const { count: remaining } = await supabase.from('topic_dossiers').select('slug', { count: 'exact', head: true }).eq('published', true);
  return NextResponse.json({
    ok: true,
    reports_checked: results.length,
    sources_checked: results.reduce((s, r) => s + r.checked, 0),
    dead: results.reduce((s, r) => s + r.dead, 0),
    mismatches: results.reduce((s, r) => s + r.mismatch, 0),
    results,
    published_reports_total: remaining ?? 0,
  });
}

export const GET = handle;
export const POST = handle;
