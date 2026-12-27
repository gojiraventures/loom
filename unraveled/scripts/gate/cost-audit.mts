/**
 * Where a gate run's money goes (Mike, 27 Dec), without paying for it: replays one candidate's gate
 * run with a stand-in checker that answers every item, and records each call the real run would make
 * (which check, fresh or stored, prompt size, repeats, source text sent more than once).
 *   npx tsx --env-file=.env.local scripts/gate/cost-audit.mts <candidate id>
 * Output tokens are not known without the model; they are estimated from stored answers.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { CHECKER_MODEL, type AskModel } from '../../src/lib/gate/checker';
import { gateCandidate, type Version } from '../../src/lib/gate/release';
import { cachedFetcher } from '../../src/lib/gate/source-text';

const [candId] = process.argv.slice(2);
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const { data: c } = await db.from('release_candidates').select('*').eq('id', candId).single();
const { data: live } = await db.rpc('live_version', { dossier: c.dossier_id });

const NAMES: [RegExp, string][] = [[/CITED SOURCE \[/, 'support (claim vs its source)'], [/SHORT: /, 'headings and pull quotes'], [/SHORT VERSIONS:/, 'short versions vs full report'],
  [/^PASSAGES:/, 'cards and audio vs report'], [/REMOVED CLAIMS:/, 'removed claims'], [/^CHANGED:/, 'change conflicts'], [/SENTENCE: /, 'uncited sentences'],
  [/^TOPIC: /, 'relevance / core'], [/./, 'other (intro, numbers, grammar)']];
const kind = (system: string, user: string) => (system.includes('dates and numbers') || system.toLowerCase().includes('numbers') && !user.startsWith('TOPIC') && !user.includes('CITED SOURCE') && !user.startsWith('SHORT VERSIONS') && !user.startsWith('CHANGED') && !user.startsWith('REMOVED') && !user.startsWith('PASSAGES') && !user.includes('SHORT: ') && !user.includes('SENTENCE: ') ? 'dates and numbers' : NAMES.find(([r]) => r.test(user))![1]);

interface Call { kind: string; fresh: boolean; stored: boolean; chars: number; key: string; retry: boolean; source?: string }
const calls: Call[] = [];
const seenItems = new Map<string, number>();
let sampled = false;
const stub = (user: string) => {
  const claims = [...user.matchAll(/--- claim (\S+):/g)].map((m) => ({ id: m[1], verdict: 'supported', quotes: [], reason: '' }));
  const items = [...user.matchAll(/^=== (?:item )?(\S+)/gm)].map((m) => ({ id: m[1], verdict: 'supported', kind: 'fine', restates: [] }));
  return JSON.stringify({ identity: 'match', claims, items, status: 'checked', conflicts: [], issues: [], problems: [], missing: [], found: { who: ['x'], when: ['x'], where: ['x'] } });
};
const record = (fresh: boolean): AskModel => async (system, user) => {
  const key = createHash('sha256').update(JSON.stringify([CHECKER_MODEL, system, user])).digest('hex').slice(0, 32);
  const stored = !fresh && existsSync(join('.gate/answers', `${key}.1.json`));
  const n = (seenItems.get(key) ?? 0) + 1; seenItems.set(key, n);
  const ids = [...user.matchAll(/--- claim (\S+):|^=== (?:item )?(\S+)/gm)];
  calls.push({ kind: kind(system, user), fresh, stored, chars: system.length + user.length, key, retry: ids.length === 1 && calls.some((x) => x.kind === kind(system, user) && x.chars > system.length + user.length),
    source: /CITED SOURCE \[(\d+)\]/.exec(user)?.[1] });
  if (process.env.SAMPLE && !sampled && /CITED SOURCE \[/.test(user)) { sampled = true; writeFileSync(process.env.SAMPLE, JSON.stringify({ system, user })); }
  return stub(user);
};
await gateCandidate({ report: c.report as Version['report'], plan: c.plan, cards: c.cards as Version['cards'], isNewReport: false },
  { report: live.report, plan: live.plan, cards: live.cards }, { ask: record(false), askFresh: record(true), removed: [], fetchSource: cachedFetcher('.gate/cache'), concurrency: 6 });

// Output size per call, from stored answers (the stand-in cannot know it).
const outs = readdirSync('.gate/answers').slice(0, 800).map((f) => { try { return (JSON.parse(readFileSync(join('.gate/answers', f), 'utf8')).text ?? '').length; } catch { return 0; } });
const outChars = outs.reduce((a, b) => a + b, 0) / Math.max(1, outs.length);
const tok = (ch: number) => Math.round(ch / 4);
const paid = calls.filter((x) => !x.stored);
const inTok = tok(paid.reduce((a, x) => a + x.chars, 0)), outTok = tok(outChars * paid.length);
console.log(`calls ${calls.length}: paid ${paid.length} (fresh ${calls.filter((x) => x.fresh).length}, stored-but-missing ${paid.filter((x) => !x.fresh).length}), reused free ${calls.length - paid.length}`);
console.log(`paid input ≈ ${inTok.toLocaleString()} tokens ($${(inTok / 1e6).toFixed(2)}), visible output ≈ ${outTok.toLocaleString()} tokens ($${(outTok * 5 / 1e6).toFixed(2)}) before reasoning tokens`);
const by = new Map<string, { n: number; ch: number; dup: number }>();
const keyCount = new Map<string, number>(); for (const x of paid) keyCount.set(x.key, (keyCount.get(x.key) ?? 0) + 1);
for (const x of paid) { const b = by.get(x.kind) ?? { n: 0, ch: 0, dup: 0 }; b.n++; b.ch += x.chars; if (keyCount.get(x.key)! > 1) b.dup++; by.set(x.kind, b); }
console.log('\npaid calls by check (calls | input tokens | calls asking an identical question again):');
for (const [k, b] of [...by].sort((a, b) => b[1].ch - a[1].ch)) console.log(`  ${k.padEnd(34)} ${String(b.n).padStart(4)} | ${tok(b.ch).toLocaleString().padStart(9)} | ${b.dup}`);
const srcs = new Map<string, { n: number; ch: number }>();
for (const x of paid.filter((x) => x.source)) { const s = srcs.get(x.source!) ?? { n: 0, ch: 0 }; s.n++; s.ch += x.chars; srcs.set(x.source!, s); }
console.log('\nsources sent most often (source | calls | input tokens):');
for (const [k, s] of [...srcs].sort((a, b) => b[1].ch - a[1].ch).slice(0, 8)) console.log(`  [${k}] ${s.n} | ${tok(s.ch).toLocaleString()}`);
console.log(`\nidentical questions paid more than once: ${[...keyCount.values()].filter((n) => n > 1).length} (${[...keyCount.values()].filter((n) => n > 1).reduce((a, n) => a + n - 1, 0)} extra calls)`);
