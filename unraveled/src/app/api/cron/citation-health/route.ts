/**
 * GET/POST /api/cron/citation-health — citation link-health rotation.
 *
 * Each run takes the published articles least-recently link-checked, extracts
 * the citation URLs from their synthesized_output, and HTTP-checks them. Only
 * genuinely dead links (404/410, re-confirmed) are recorded — as editorial_review
 * flags of type 'dead_link' (deduped), so they show up in the normal editorial
 * review flow alongside the QA flags. Anti-bot 403/429 and transient 5xx/timeouts
 * are deliberately ignored (scholarly hosts do this to scripts; the page is fine
 * for readers). link_checked_at advances the rotation.
 *
 * Running on Vercel (not a sandbox) means hosts like OpenLibrary resolve normally.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { extractUrls, findDeadUrls } from '@/lib/research/integrity/link-health';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const ARTICLES_PER_RUN = 5;

interface Flag {
  id: string; type: string; severity: string; status: string;
  section: string; excerpt: string; issue: string; suggested_fix: string;
}

async function run() {
  const supabase = createServerSupabaseClient();

  const { data: articles } = await supabase
    .from('topic_dossiers')
    .select('topic, title, synthesized_output, editorial_review, link_checked_at')
    .eq('published', true)
    .order('link_checked_at', { ascending: true, nullsFirst: true })
    .limit(ARTICLES_PER_RUN);

  const report: { topic: string; checked: number; dead: string[] }[] = [];

  for (const a of articles ?? []) {
    const urls = extractUrls(JSON.stringify(a.synthesized_output ?? {}));
    const dead = urls.length ? await findDeadUrls(urls) : [];

    if (dead.length) {
      const review = (a.editorial_review ?? {}) as { flags?: Flag[] };
      const flags: Flag[] = Array.isArray(review.flags) ? review.flags : [];
      const already = new Set(flags.filter((f) => f.type === 'dead_link').map((f) => f.excerpt));
      let n = flags.length;
      for (const d of dead) {
        if (already.has(d.url)) continue; // don't re-flag the same dead URL
        flags.push({
          id: `dl${++n}`, type: 'dead_link', severity: 'medium', status: 'pending',
          section: 'sources', excerpt: d.url,
          issue: `Cited URL returns HTTP ${d.code} (dead link).`,
          suggested_fix: 'Replace with a working URL for the same source, or remove the link and keep the citation text.',
        });
      }
      await supabase.from('topic_dossiers').update({
        editorial_review: { ...review, flags },
        link_checked_at: new Date().toISOString(),
      }).eq('topic', a.topic);
    } else {
      await supabase.from('topic_dossiers').update({ link_checked_at: new Date().toISOString() }).eq('topic', a.topic);
    }

    report.push({ topic: a.topic as string, checked: urls.length, dead: dead.map((d) => d.url) });
  }

  return { ok: true, articles: report.length, report };
}

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await run());
}
export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await run());
}
