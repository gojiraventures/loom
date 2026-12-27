/**
 * Review sheet for the re-check (Mike, 27 Dec: "before you count something as false, contradictory or
 * wrongly sourced, check it against the source or the page"). For every such problem it prints what a
 * person needs to judge it: the claim, the checker's reason, and for source problems the best passages
 * in the WHOLE cached source page (more and wider than the checker saw), with the claim's key words
 * searched for directly; for short-versus-full problems, whether each quoted passage is really on the
 * page. Read only; no model calls.
 *
 *   npx tsx --env-file=.env.local scripts/gate/recheck-review.mts <recheck.json> [slug-substring ...] > review.txt
 */
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { readerFields } from '../../src/lib/gate/fields';
import { applyEdits, applyHides } from '../../src/lib/gate/hides';
import { quoteFound, selectPassages } from '../../src/lib/gate/passages';
import { parsePlan } from '../../src/lib/gate/reader-plan';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import type { GateIssue, ReportRow } from '../../src/lib/gate/types';

export const CATEGORY: Record<string, 'false' | 'contradictory' | 'wrongly sourced' | 'uncited' | 'other'> = {
  unsupported_claim: 'false', overstated: 'false', numbers_wrong: 'false', removed_claim: 'false',
  versions_disagree: 'contradictory', heading_mismatch: 'contradictory', count_mismatch: 'contradictory', change_conflict: 'contradictory', dangling_reference: 'contradictory',
  wrong_source: 'wrongly sourced', source_mismatch: 'wrongly sourced', bad_citation_number: 'wrongly sourced', dead_link: 'wrongly sourced',
  uncited_fact: 'uncited', missing_citation: 'uncited', unsourced_certainty: 'uncited', missing_link: 'uncited', unverified_without_search: 'uncited',
};
const [file, ...only] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(file, 'utf8')) as { results: { slug: string; title: string; issues?: (GateIssue & { runs: number[]; sid?: string })[] }[] } | (GateIssue & { slug: string; sid: string; runs: number[] })[];
// A sample file (a list of flags with ids) is grouped by report; a re-check file is used as is.
const data = Array.isArray(raw)
  ? { results: [...new Set(raw.map((x) => x.slug))].map((slug) => ({ slug, title: slug, issues: raw.filter((x) => x.slug === slug) })) }
  : raw;
const range = process.env.SIDS ? process.env.SIDS.split('-') : null;
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const cache = cachedFetcher('.gate/cache', 24 * 365);
const clip = (s: string, n = 700) => (s.length > n ? `${s.slice(0, n)}…` : s).replace(/\s+/g, ' ');

for (const r of data.results) {
  if (!r.issues || (only.length && !only.some((s) => r.slug.includes(s)))) continue;
  const todo = r.issues.filter((i) => ['false', 'contradictory', 'wrongly sourced'].includes(CATEGORY[i.check] ?? ''))
    .filter((i) => !range || !i.sid || (i.sid >= range[0] && i.sid <= range[1]));
  if (!todo.length) continue;
  const { data: d } = await db.from('topic_dossiers').select('id').eq('slug', r.slug).single();
  const { data: live } = await db.rpc('live_version', { dossier: d!.id });
  const plan = parsePlan(live.plan);
  const shown = applyHides(applyEdits(live.report as ReportRow, plan.edits), plan.hides);
  const sources = shown.synthesized_output.sources ?? [];
  const pageText = readerFields(shown).map((f) => f.text).join('\n') + '\n' + (live.cards ?? []).map((c: { bio?: string; context?: string }) => `${c.context ?? ''} ${c.bio ?? ''}`).join('\n') + '\n' + (live.report.audio_script ?? '');
  console.log(`\n################ ${r.slug} — ${todo.length} to check`);
  for (const [n, i] of todo.entries()) {
    console.log(`\n=== ${i.sid ?? `${r.slug}#${n + 1}`} ${r.slug.slice(0, 40)} [${CATEGORY[i.check]}] ${i.check} @ ${i.where} (runs ${i.runs.join(',')})`);
    if (i.excerpt) console.log(`CLAIM: ${clip(i.excerpt, 400)}`);
    console.log(`CHECKER: ${clip(i.reason, 600)}`);
    if (CATEGORY[i.check] === 'contradictory') {
      for (const q of [...i.reason.matchAll(/"([^"]{12,})"/g)].map((m) => m[1].replace(/[.…]+$/, ''))) console.log(`  on page? ${quoteFound(q, pageText) ? 'yes' : 'NO'}: "${clip(q, 160)}"`);
      continue;
    }
    const nums = [...new Set([...`${i.reason}`.matchAll(/Source \[(\d+)\]/g), ...`${i.where}`.matchAll(/Source \[(\d+)\]/g)].map((m) => Number(m[1])))];
    for (const k of nums) {
      const s = sources[k - 1];
      if (!s) { console.log(`  [${k}] not in the source list`); continue; }
      const st = s.url ? await cache(s.url).catch(() => null) : null;
      console.log(`  [${k}] ${s.title}${s.author ? ` — ${s.author}` : ''}${s.year ? ` (${s.year})` : ''} ${s.url ?? '(no link)'}; page title: ${st?.title ?? '?'}; ${st?.text ? `${st.text.length} chars` : 'unreadable'}`);
      if (!st?.text || !i.excerpt) continue;
      // A catalogue or landing page (not the work itself): say so instead of printing its menus.
      if (st.text.length < 9000 && /Internet Archive|Borrow|Add to cart|Google Books|Sign in to|Buy this book|View Metadata|Download options/i.test(st.text)) { console.log('    LANDING OR CATALOGUE PAGE: the work itself is not at this link'); continue; }
      // The claim's names and numbers, searched for across the whole page (not only the checker's passages).
      const keys = [...new Set((i.excerpt.match(/\b(\d[\d,.]*|[A-Z][\p{L}'’-]{2,})\b/gu) ?? []).filter((w) => !/^(The|This|That|These|In|On|A|An|And|But|Both|It|Its|While|However|Some|Many|Genesis)$/.test(w)))];
      const full = st.text;
      const hits = keys.map((k) => ({ k, n: full.split(k).length - 1 }));
      console.log(`    key words found: ${hits.map((h) => `${h.k}×${h.n}`).join(', ') || '(none to search)'}`);
      const low = full;
      const wins: { at: number; score: number }[] = [];
      for (let at = 0; at < low.length; at += 200) {
        const w = low.slice(at, at + 400);
        const score = keys.filter((k) => w.includes(k)).length;
        if (score >= 2) wins.push({ at, score });
      }
      wins.sort((a, b) => b.score - a.score);
      const shownAt: number[] = [];
      for (const w of wins) { if (shownAt.length >= 2 || shownAt.some((x) => Math.abs(x - w.at) < 400)) continue; shownAt.push(w.at); console.log(`    near: …${clip(low.slice(w.at, w.at + 400), 320)}…`); }
      if (!shownAt.length) for (const p of selectPassages(st.text, i.excerpt, 1, 500)) console.log(`    passage: ${clip(p.text, 500)}`);
    }
  }
}
