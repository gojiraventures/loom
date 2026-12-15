/**
 * Dossier QA loop: check → fix → re-check, until an article is clean.
 *
 * Built after a review found the same faults across most published articles:
 * text cut off mid-word, pipeline internals in prose ("finding b7119a30",
 * "convergence score of 62"), sections about our own agents, mismatched or
 * invented citations, factual errors and contradictions.
 *
 * Checks, in order:
 *   1. Deterministic (no model): truncation, pipeline artifacts, dashes,
 *      self-reference, citation numbers beyond the bibliography, too few
 *      sources, missing reader-facing fields.
 *   2. Fact-check per section by Perplexity (web-grounded). Lineage rule
 *      (CLAUDE.md): the prose is written by Claude/Gemini, so the validator
 *      is a different family; fact-check = Perplexity.
 *   3. Cross-section contradictions by Gemini.
 * Fixes are field-scoped copy edits by Claude that apply exactly the
 * validator's correction and never add sources. Truncation is fixed
 * deterministically by trimming to the last complete sentence, so no text is
 * invented to "finish" a cut-off thought.
 */
import { createServerSupabaseClient } from '@/lib/supabase';
import { queryClaude } from '@/lib/research/llm/claude';
import { queryGemini } from '@/lib/research/llm/gemini';
import { trackCost } from '@/lib/research/llm/cost-tracker';
import { FACT_CHECK_PANEL, panelQuorumFailure, type PanelChecker } from './fact-checkers';
import { parseJsonResponse } from '@/lib/research/llm/parse';
import { sanitizeProseDeep, stripPipelineArtifacts, stripTypographicDashes } from '@/lib/text-sanitize';
import { isAboutOwnProcess } from '@/lib/research/scope-gate';
import type { SynthesizedOutput } from '@/lib/research/types';

export type Severity = 'high' | 'medium' | 'low';

export interface QaIssue {
  path: string;            // e.g. "executive_summary", "key_findings.3.finding"
  kind: 'truncated' | 'artifact' | 'self_reference' | 'dash' | 'citations' | 'missing' | 'factual' | 'contradiction' | 'unsupported' | 'off_topic';
  severity: Severity;
  excerpt?: string;
  issue: string;
  fix?: string;
}

export interface DossierRow {
  id: string;
  topic: string;
  title: string;
  slug: string | null;
  published: boolean;
  synthesized_output: SynthesizedOutput;
  quick_brief: string | null;
  driving_question: string | null;
  editorial_review?: { qa_best?: QaBest; status?: string } | null;
}

/** Best version seen across rounds (fewest blockers), so a round can't leave things worse. */
interface QaBest {
  blockers: number;
  synthesized_output: SynthesizedOutput;
  quick_brief: string | null;
  issues: QaIssue[];
}

// ── Prose field access ───────────────────────────────────────────────────────

type Obj = Record<string, unknown>;

/** Every reader-facing prose string in the article, by path. */
export function proseFields(output: SynthesizedOutput): { path: string; text: string; isTitle?: boolean }[] {
  const o = output as unknown as Obj;
  const out: { path: string; text: string; isTitle?: boolean }[] = [];
  const add = (path: string, v: unknown, isTitle = false) => {
    if (typeof v === 'string' && v.trim()) out.push({ path, text: v, isTitle });
  };
  for (const k of ['executive_summary', 'advocate_case', 'skeptic_case']) add(k, o[k]);
  (o.key_findings as Obj[] | undefined)?.forEach((f, i) => add(`key_findings.${i}.finding`, f?.finding));
  (o.jaw_drop_layers as Obj[] | undefined)?.forEach((l, i) => { add(`jaw_drop_layers.${i}.title`, l?.title, true); add(`jaw_drop_layers.${i}.content`, l?.content); });
  (o.open_questions as unknown[] | undefined)?.forEach((q, i) => add(`open_questions.${i}`, q));
  for (const map of ['how_cultures_describe', 'faith_perspectives']) {
    const m = o[map] as Obj | undefined;
    if (m && typeof m === 'object' && !Array.isArray(m)) for (const [k, v] of Object.entries(m)) add(`${map}.${k}`, v);
  }
  (o.circumstantial_convergence as Obj[] | undefined)?.forEach((c, i) => add(`circumstantial_convergence.${i}.notes`, c?.notes));
  (o.legendary_patterns as Obj[] | undefined)?.forEach((p, i) => { add(`legendary_patterns.${i}.pattern`, p?.pattern, true); add(`legendary_patterns.${i}.notes`, p?.notes); });
  return out;
}

function getPath(root: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((cur, key) => (cur && typeof cur === 'object' ? (cur as Obj)[key] : undefined), root);
}

function setPath(root: unknown, path: string, value: unknown): void {
  const keys = path.split('.');
  let cur = root as Obj;
  for (const k of keys.slice(0, -1)) cur = cur[k] as Obj;
  cur[keys[keys.length - 1]] = value;
}

// ── 1. Deterministic checks ─────────────────────────────────────────────────

const TERMINAL = /[.!?…"'”’)\]]\s*(\[\d+(?:[,\s]+\d+)*\])?\s*$/;
const SCORE_TALK = /\b(convergence score|composite score|confidence (level|rating|score|of \d)|confidence of 0?\.\d|score of \d+|\d+ out of 100|scored? (at )?0?\.\d\d)\b/i;
const PIPELINE_NAMES = /\b(Control Text Test|A Priori Commitment|Exhaustive Search Disclosure|semantic (similarity|clustering) analysis|Structural Scoring Matrix|shared[_ ]elements[_ ]matrix|debate round)\b/i;
const SELF_TALK = /\b(specialist agents?|research agents?|the agents?\b|our (research )?(pipeline|system|agents?)|research (pipeline|apparatus)|domain[- ]mismatch)\b/i;

export function deterministicIssues(d: Pick<DossierRow, 'synthesized_output' | 'quick_brief' | 'driving_question'>): QaIssue[] {
  const o = d.synthesized_output;
  const issues: QaIssue[] = [];
  const fields = proseFields(o);
  if (d.quick_brief) fields.push({ path: '@quick_brief', text: d.quick_brief });

  for (const f of fields) {
    const t = f.text.trim();
    if (!f.isTitle && t.length > 30 && !TERMINAL.test(t)) {
      issues.push({ path: f.path, kind: 'truncated', severity: 'high', excerpt: t.slice(-80), issue: 'Text ends mid-sentence' });
    }
    if (stripPipelineArtifacts(t) !== t) issues.push({ path: f.path, kind: 'artifact', severity: 'high', issue: 'Internal finding IDs or confidence values in prose' });
    const score = t.match(SCORE_TALK)?.[0] ?? t.match(PIPELINE_NAMES)?.[0];
    if (score) issues.push({ path: f.path, kind: 'artifact', severity: 'high', excerpt: score, issue: 'Mentions internal scores or method names', fix: 'Remove the reference to internal scores, confidence values or method names; keep the substantive point and attribute it to the evidence or scholars instead.' });
    const self = t.match(SELF_TALK)?.[0];
    if (self) issues.push({ path: f.path, kind: 'self_reference', severity: 'high', excerpt: self, issue: 'Talks about our research process instead of the subject', fix: 'Rewrite so the text is about the subject and the evidence, not about agents, analysts or the research process. If the sentence has no substantive content without that framing, remove it.' });
    if (/[—–]/.test(t)) issues.push({ path: f.path, kind: 'dash', severity: 'low', issue: 'Em/en dash (house style)' });
  }

  if (isAboutOwnProcess(o)) issues.push({ path: 'executive_summary', kind: 'self_reference', severity: 'high', issue: 'Article is about our research process rather than the topic' });

  const sources = o.sources ?? [];
  if (sources.length < 5) issues.push({ path: 'sources', kind: 'citations', severity: 'high', issue: `Only ${sources.length} sources` });
  const cited = [...JSON.stringify(o).matchAll(/\[(\d+(?:[,\s]+\d+)*)\]/g)].flatMap((m) => m[1].split(/[,\s]+/).map(Number));
  const maxCited = cited.length ? Math.max(...cited) : 0;
  if (maxCited > sources.length) issues.push({ path: 'sources', kind: 'citations', severity: 'high', issue: `Prose cites [${maxCited}] but there are ${sources.length} sources` });

  if (!o.executive_summary?.trim()) issues.push({ path: 'executive_summary', kind: 'missing', severity: 'high', issue: 'Empty executive summary' });
  if ((o.key_findings ?? []).length < 3) issues.push({ path: 'key_findings', kind: 'missing', severity: 'high', issue: 'Fewer than 3 key findings' });
  if (!d.quick_brief) issues.push({ path: '@quick_brief', kind: 'missing', severity: 'medium', issue: 'No quick brief' });
  if (!d.driving_question) issues.push({ path: '@driving_question', kind: 'missing', severity: 'medium', issue: 'No driving question' });
  return issues;
}

/** Trim a cut-off text to its last complete sentence. Returns '' if none. */
export function trimToLastSentence(text: string): string {
  const m = text.match(/^[\s\S]*[.!?…](["'”’)\]])?(\s*\[\d+(?:[,\s]+\d+)*\])?/);
  return m ? m[0].trim() : '';
}

// ── 2/3. Model checks ───────────────────────────────────────────────────────

interface RawFlag { path?: string; severity?: string; kind?: string; excerpt?: string; issue?: string; fix?: string }

const FACT_SYSTEM = `You are a meticulous fact-checker for a research publication. Search the web to verify claims. Report ONLY concrete, verifiable problems you are confident about:
- factual: wrong names, dates, numbers, places, attributions (who wrote/found/said what), misdescribed sources
- unsupported: allegations about living people or organisations stated as fact without support; sensational claims the evidence does not support
- off_topic: material unrelated to the article's subject (e.g. listing cultures that have no connection to it)
- unsupported (citations): when a passage cites [n], the CITED SOURCES list gives that source's bibliographic details; if the cited source (search for it) does not support the claim it is attached to, flag it and give a fix that removes or qualifies the claim.
- headings: fields whose path ends in ".title", plus "subtitle", are headlines. Flag a headline as unsupported when it claims more than its section supports or states something false; the fix is a corrected headline that stays punchy but accurate.
Do not flag interpretation, framing, style, or claims that are clearly presented as contested or speculative. Do not flag things you cannot verify either way. Fields named advocate_case and skeptic_case are deliberately one-sided arguments: judge only the facts they state, and flag them only when they present something uncertain or false as established fact.
For each problem give the exact excerpt (verbatim, max 160 chars) and a corrected replacement or instruction that a copy editor can apply without adding new citations. Return ONLY JSON: {"flags":[{"path":"<field path given>","severity":"high|medium|low","kind":"factual|unsupported|off_topic","excerpt":"...","issue":"...","fix":"..."}]}. Use high for errors a knowledgeable reader would catch or that misstate a person's actions; medium for real but minor inaccuracies. If there are no problems return {"flags":[]}.`;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Perplexity rate-limits bursts: retry 429s with backoff. */
async function withRateLimitRetry<T>(fn: () => Promise<T>, attempts = 6): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= attempts - 1 || !/\b429\b|rate limit/i.test(e instanceof Error ? e.message : String(e))) throw e;
      await sleep(5000 * 2 ** i);
    }
  }
}

/**
 * The prose fact-check is a multi-family web-grounded panel (see ./fact-checkers).
 * Every checker runs against each chunk and their flags are unioned; no single
 * family passes or fails an article alone (quorum enforced in modelIssues).
 */

function citedSourcesFor(text: string, sources: SynthesizedOutput['sources']): string {
  const nums = [...new Set([...text.matchAll(/\[(\d+(?:[,\s]+\d+)*)\]/g)].flatMap((m) => m[1].split(/[,\s]+/).map(Number)))].sort((a, b) => a - b);
  const lines = nums.map((n) => {
    const s = sources?.[n - 1];
    return s ? `[${n}] ${s.author ?? 'unknown author'} (${s.year ?? 'n.d.'}). ${s.title}${s.url ? ` <${s.url}>` : ''}` : `[${n}] (no such source in the bibliography)`;
  });
  return lines.length ? `\n\nCITED SOURCES:\n${lines.join('\n')}` : '';
}

async function factCheckChunk(title: string, chunk: { path: string; text: string }[], sources: SynthesizedOutput['sources'], checker: PanelChecker): Promise<RawFlag[]> {
  const body = chunk.map((f) => `<<${f.path}>>\n${f.text}`).join('\n\n');
  const userPrompt = `Article: "${title}"\n\nCheck these fields (each starts with <<path>>):\n\n${body}${citedSourcesFor(body, sources)}`;
  const res = await withRateLimitRetry(() => checker.run(FACT_SYSTEM, userPrompt, 6000));
  // Instrument per checker: these calls bypass `route`, so without this they never
  // reach ai_research_log and each provider's volume/cost/health can't be measured.
  trackCost(res, `qa-fact-check:${checker.id}`, null, `QA fact-check [${checker.id}]: ${title}`);
  const parsed = parseJsonResponse(res) as { flags?: RawFlag[] } | null;
  if (!parsed || !Array.isArray(parsed.flags)) throw new Error('fact-check returned unparseable output');
  return parsed.flags;
}

async function contradictionCheck(title: string, fields: { path: string; text: string }[]): Promise<RawFlag[]> {
  const body = fields.map((f) => `<<${f.path}>>\n${f.text}`).join('\n\n').slice(0, 120000);
  const res = await queryGemini({
    provider: 'gemini',
    systemPrompt: `You check a research article for internal contradictions: two sections stating incompatible facts (different dates, numbers, names, or one section asserting what another says is unproven). Only report real conflicts, not a hedge versus a stronger restatement unless the stronger one asserts as fact what the other calls unestablished. For each, name the path of the section that is WRONG or overstated, quote it exactly (max 160 chars), and give a fix that makes it consistent with the better-supported section. Return ONLY JSON: {"flags":[{"path":"...","severity":"high|medium","kind":"contradiction","excerpt":"...","issue":"...","fix":"..."}]}`,
    userPrompt: `Article: "${title}"\n\n${body}`,
    maxTokens: 6000,
    temperature: 0.1,
    jsonMode: true,
  });
  // Instrument: contradiction check also bypasses `route`; log it so the QA stage
  // is fully measurable (see fact-check note above).
  trackCost(res, 'qa-contradiction', null, `QA contradiction: ${title}`);
  const parsed = (res.parsed ?? parseJsonResponse(res)) as { flags?: RawFlag[] } | null;
  return parsed?.flags ?? [];
}

function chunkFields(fields: { path: string; text: string }[], maxChars = 9000) {
  const chunks: { path: string; text: string }[][] = [];
  let cur: { path: string; text: string }[] = [];
  let size = 0;
  for (const f of fields) {
    if (size + f.text.length > maxChars && cur.length) { chunks.push(cur); cur = []; size = 0; }
    cur.push(f); size += f.text.length;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

function toIssue(f: RawFlag, validPaths: Set<string>): QaIssue | null {
  if (!f.path || !validPaths.has(f.path) || !f.issue) return null;
  const severity: Severity = f.severity === 'high' ? 'high' : f.severity === 'low' ? 'low' : 'medium';
  const kind = (['factual', 'unsupported', 'off_topic', 'contradiction'] as const).find((k) => k === f.kind) ?? 'factual';
  return { path: f.path, kind, severity, excerpt: f.excerpt, issue: f.issue, fix: f.fix };
}

export async function modelIssues(d: DossierRow): Promise<QaIssue[]> {
  // Headlines are checked too (jaw-drop titles, legendary-pattern headings, subtitle)
  const fields = proseFields(d.synthesized_output);
  if (d.synthesized_output.subtitle?.trim()) fields.unshift({ path: 'subtitle', text: d.synthesized_output.subtitle });
  const valid = new Set(fields.map((f) => f.path));
  // Fail closed: a check that didn't run must never read as "no problems".
  const failures: string[] = [];
  // The contradiction check (Gemini) runs alongside the fact-checks.
  const contradictions = contradictionCheck(d.title, fields).catch((e) => { failures.push(`contradiction check: ${e.message}`); return [] as RawFlag[]; });
  // Panel: every (chunk × checker) pair through a pool of 8 concurrent calls.
  // A checker that throws (down provider, 429s exhausted) is recorded but does not
  // sink the run; the union of the survivors stands as long as quorum is met.
  const checkers = FACT_CHECK_PANEL;
  const tasks = chunkFields(fields).flatMap((c) => checkers.map((checker) => ({ c, checker })));
  const factFlags: RawFlag[][] = [];
  const okCheckers = new Set<string>();
  const checkerErrors = new Map<string, string>();
  const queue = [...tasks];
  await Promise.all(Array.from({ length: Math.min(8, queue.length) }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      try {
        factFlags.push(await factCheckChunk(d.title, t.c, d.synthesized_output.sources, t.checker));
        okCheckers.add(t.checker.id);
      } catch (e) {
        checkerErrors.set(t.checker.id, e instanceof Error ? e.message : String(e));
      }
    }
  }));
  // Fail closed only if too few families reported. One dead provider (e.g.
  // Perplexity out of credits) must not block QA when others covered the article.
  const quorumFail = panelQuorumFailure(okCheckers, checkerErrors, checkers.length);
  if (quorumFail) {
    failures.push(quorumFail);
  } else if (checkerErrors.size) {
    console.warn(`[qa] fact-check panel: ${okCheckers.size}/${checkers.length} up; down: ${[...checkerErrors.keys()].join(', ')}`);
  }
  const results = [...factFlags, await contradictions];
  // Union across checkers, de-duplicated by span. When several families flag the
  // same span, keep the HIGHEST severity (sort before dedup so it wins).
  const sevRank: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
  const seenFlag = new Set<string>();
  const issues = results.flat()
    .map((f) => toIssue(f, valid))
    .filter((i): i is QaIssue => i !== null)
    .sort((a, b) => sevRank[a.severity] - sevRank[b.severity])
    .filter((i) => {
      const key = `${i.path}|${(i.excerpt ?? i.issue).toLowerCase().replace(/\W+/g, '').slice(0, 60)}`;
      if (seenFlag.has(key)) return false;
      seenFlag.add(key);
      return true;
    });
  for (const msg of failures) {
    console.warn('[qa]', msg.slice(0, 300));
    issues.push({ path: '@checks', kind: 'missing', severity: 'high', issue: `A check failed to run, so the article is not verified: ${msg.slice(0, 200)}` });
  }
  return issues;
}

// ── Fixing ──────────────────────────────────────────────────────────────────

async function rewriteField(text: string, issues: QaIssue[]): Promise<string> {
  const list = issues.map((i, n) => `${n + 1}. ${i.issue}${i.excerpt ? `\n   Excerpt: "${i.excerpt}"` : ''}${i.fix ? `\n   Fix: ${i.fix}` : ''}`).join('\n');
  const res = await queryClaude({
    provider: 'claude',
    model: 'claude-opus-5-5',
    systemPrompt: `You are a precise copy editor. Apply ONLY the listed corrections to the text, making the smallest edits that resolve each one. Do not change anything else: keep every other sentence, fact, citation marker [n] and the overall length. Never add new sources, citation markers, facts or claims beyond what a correction states. If a correction says to remove something, remove it cleanly. Never use em dashes or en dashes. Never mention scores, confidence values, IDs, agents or the research process. Return ONLY the corrected text.`,
    userPrompt: `TEXT:\n${text}\n\nCORRECTIONS:\n${list}\n\nReturn the full corrected text.`,
    // Generous: the model may reason before answering, and a cut-off reply is discarded
    maxTokens: Math.min(32000, Math.ceil(text.length / 2) + 8000),
    temperature: 0.1,
  });
  const out = (res.text ?? '').trim();
  if (!out || res.stopReason === 'max_tokens' || out.length < text.length * 0.4) return text; // refuse a damaged rewrite
  return stripPipelineArtifacts(stripTypographicDashes(out));
}

/** Applies fixes in place. Returns how many fields changed. */
export async function applyFixes(d: DossierRow, issues: QaIssue[]): Promise<number> {
  const out = d.synthesized_output;
  let changed = 0;

  // Truncation: deterministic trim (never invent an ending). Drop array items left empty.
  const emptied: string[] = [];
  for (const i of issues.filter((x) => x.kind === 'truncated')) {
    if (i.path === '@quick_brief') {
      d.quick_brief = trimToLastSentence(d.quick_brief ?? '') || null;
      changed++;
      continue;
    }
    const cur = getPath(out, i.path);
    if (typeof cur !== 'string') continue;
    const trimmed = trimToLastSentence(cur);
    if (trimmed.length >= 40) setPath(out, i.path, trimmed);
    else emptied.push(i.path);
    changed++;
  }

  // Everything that needs judgment: one rewrite per field with all its issues.
  const byPath = new Map<string, QaIssue[]>();
  for (const i of issues) {
    if (i.kind === 'truncated' || i.kind === 'dash' || i.kind === 'missing' || i.kind === 'citations') continue;
    if (i.path.startsWith('@') || emptied.includes(i.path)) continue;
    if (i.kind === 'artifact' && !i.excerpt) continue; // mechanical leftovers: handled by sanitize below
    byPath.set(i.path, [...(byPath.get(i.path) ?? []), i]);
  }
  await Promise.all([...byPath].map(async ([path, list]) => {
    const cur = getPath(out, path);
    if (typeof cur !== 'string') return;
    const next = await rewriteField(cur, list);
    if (next !== cur) { setPath(out, path, next); changed++; }
  }));

  // Remove array items that were cut down to nothing usable
  for (const path of emptied.sort().reverse()) {
    const m = path.match(/^(key_findings|jaw_drop_layers|open_questions|circumstantial_convergence)\.(\d+)/);
    if (m) {
      const arr = (out as unknown as Obj)[m[1]] as unknown[];
      arr.splice(Number(m[2]), 1);
    } else {
      const parts = path.split('.');
      if (parts.length === 2 && ['how_cultures_describe', 'faith_perspectives'].includes(parts[0])) {
        delete ((out as unknown as Obj)[parts[0]] as Obj)[parts[1]];
      }
    }
    changed++;
  }

  d.synthesized_output = sanitizeProseDeep(out);
  if (d.quick_brief) d.quick_brief = stripPipelineArtifacts(stripTypographicDashes(d.quick_brief));
  return changed;
}

// ── Missing reader-facing fields ───────────────────────────────────────────

async function fillMissing(d: DossierRow): Promise<void> {
  const summary = d.synthesized_output.executive_summary ?? '';
  if (!d.driving_question) {
    const r = await queryClaude({
      provider: 'claude',
      model: 'claude-opus-5-5',
      systemPrompt: 'Write the single driving question for a research article: one sentence, under 30 words, ending in a question mark, that names the real tension the article investigates. Only ask what the article actually addresses. No em or en dashes. Return only the question.',
      userPrompt: `Title: ${d.title}\n\nSummary:\n${summary.slice(0, 3000)}`,
      maxTokens: 4000,
      temperature: 0.4,
    });
    const q = stripTypographicDashes(r.text.trim().replace(/^["']|["']$/g, ''));
    if (q.endsWith('?')) d.driving_question = q;
  }
  if (!d.quick_brief) {
    const r = await queryClaude({
      provider: 'claude',
      model: 'claude-opus-5-5',
      systemPrompt: 'Write a quick brief: a 250 to 350 word summary a busy reader can absorb in 90 seconds. Confident, precise, no filler. Lead with the most important finding. Only state what the summary supports. Never use em or en dashes. Never mention scores, confidence values, IDs, agents or how the research was produced. Return only the text.',
      userPrompt: `Title: ${d.title}\n\nSummary:\n${summary}\n\nKey findings:\n${(d.synthesized_output.key_findings ?? []).map((k) => `- ${k.finding}`).join('\n')}`,
      maxTokens: 8000,
      temperature: 0.4,
    });
    const brief = stripPipelineArtifacts(stripTypographicDashes(r.text.trim()));
    if (r.stopReason !== 'max_tokens' && TERMINAL.test(brief) && brief.length > 200) d.quick_brief = brief;
  }
}


// ── Last-resort removal ─────────────────────────────────────────────────────

const ARRAY_ITEM = /^(key_findings|jaw_drop_layers|open_questions|circumstantial_convergence)\.(\d+)(\.|$)/;
const MAP_ENTRY = /^(faith_perspectives|how_cultures_describe)\.(.+)$/;
const LEGENDARY = /^legendary_patterns\.(\d+)\./;
const PROSE = new Set(['executive_summary', 'advocate_case', 'skeptic_case']);
const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();

/** Plan removal of every blocker, or null if any one can't be removed safely. */
export function planRemovals(output: SynthesizedOutput, blockers: QaIssue[]): { apply: () => void; summary: string } | null {
  if (blockers.length === 0) return null;
  const o = output as unknown as Obj;
  const arrayDrops = new Map<string, Set<number>>();
  const mapDrops: [string, string][] = [];
  const sentenceDrops: [string, string][] = [];

  for (const i of blockers) {
    // Content problems and leftover internals (method names, meta-talk) can be
    // removed; structural ones (truncation, missing fields, citations) cannot.
    if (!['factual', 'unsupported', 'off_topic', 'contradiction', 'artifact', 'self_reference'].includes(i.kind)) return null;
    const arr = i.path.match(ARRAY_ITEM) ?? (i.path.match(LEGENDARY) ? [i.path, 'legendary_patterns', i.path.match(LEGENDARY)![1]] : null);
    const map = i.path.match(MAP_ENTRY);
    if (arr) {
      arrayDrops.set(arr[1], (arrayDrops.get(arr[1]) ?? new Set()).add(Number(arr[2])));
    } else if (map) {
      mapDrops.push([map[1], map[2]]);
    } else if (PROSE.has(i.path) && i.excerpt) {
      const text = String(o[i.path] ?? '');
      const sentences = text.match(/[^.!?]+[.!?]+(?:["'”’)\]]*)(?:\s*\[\d+(?:[,\s]+\d+)*\])?\s*/g) ?? [];
      const hit = sentences.find((sen) => norm(sen).includes(norm(i.excerpt!).slice(0, 80)));
      if (!hit) return null;
      sentenceDrops.push([i.path, hit]);
    } else {
      return null;
    }
  }
  const kf = arrayDrops.get('key_findings');
  if (kf && ((o.key_findings as unknown[])?.length ?? 0) - kf.size < 3) return null;

  return {
    summary: [...[...arrayDrops].map(([k, v]) => `${k}[${[...v].join(',')}]`), ...mapDrops.map(([k, v]) => `${k}.${v}`), ...sentenceDrops.map(([k]) => `${k} (sentence)`)].join(', '),
    apply: () => {
      for (const [section, idx] of arrayDrops) o[section] = (o[section] as unknown[]).filter((_, n) => !idx.has(n));
      for (const [section, key] of mapDrops) delete (o[section] as Obj)[key];
      for (const [path, sentence] of sentenceDrops) o[path] = String(o[path]).replace(sentence, '').replace(/\s{2,}/g, ' ').trim();
    },
  };
}

// ── The loop ────────────────────────────────────────────────────────────────

export interface QaResult {
  topic: string;
  passed: boolean;
  rounds: number;
  remaining: QaIssue[];
  log: string[];
}

// High-severity problems block publishing; medium ones are fixed while rounds remain but don't block
// (a model reviewer surfaces slightly different minor nits each pass, so zero-medium never converges).
const blocking = (i: QaIssue) => i.severity === 'high';

async function loadDossier(topic: string): Promise<DossierRow> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('topic_dossiers')
    .select('id, topic, title, slug, published, synthesized_output, quick_brief, driving_question, editorial_review')
    .eq('topic', topic)
    .single();
  if (error || !data) throw new Error(`QA: dossier "${topic}" not found`);
  return data as DossierRow;
}

export interface QaRoundResult {
  passed: boolean;
  /** True when no further round should run (passed, or final round failed). */
  done: boolean;
  remaining: QaIssue[];
  log: string[];
  /** A check couldn't run (provider outage, bad key): no verdict either way. */
  inconclusive?: boolean;
}

/**
 * One check-and-fix round, persisted. Runs standalone so the cloud pipeline
 * can execute each round as its own job inside the function time limit.
 *   round 1-2: fix blocking + medium issues; later rounds: blockers only.
 *   final round: if blockers remain, remove them (last resort) or fail.
 */
export async function runQaRound(topic: string, round: number, maxRounds: number): Promise<QaRoundResult> {
  const d = await loadDossier(topic);
  const log: string[] = [];
  await fillMissing(d);
  const det = deterministicIssues(d);
  const model = await modelIssues(d);
  let remaining = [...det, ...model];
  let blockers = remaining.filter(blocking);
  log.push(`round ${round}: ${det.length} deterministic, ${model.length} model (${blockers.length} blocking)`);

  // A check that couldn't run (provider outage, revoked key) says nothing about
  // the article. Stop without editing: rewriting against a partial review, or
  // failing a live article over an outage, would both be wrong. A live article
  // keeps its previous verdict; a draft is left for review.
  const unavailable = model.filter((i) => i.path === '@checks');
  if (unavailable.length) {
    if (!d.published || d.editorial_review?.status === 'running') await save(d, remaining, false);
    log.push(`round ${round}: stopped, ${unavailable.length} check(s) could not run; no verdict`);
    return { passed: false, done: true, inconclusive: true, remaining, log };
  }

  // Remember the best reviewed version (fewest blockers). Fixes can introduce
  // new errors; the final round falls back to the best version, never worse.
  const prevBest = round > 1 ? d.editorial_review?.qa_best : undefined;
  const best: QaBest = prevBest && prevBest.blockers <= blockers.length
    ? prevBest
    : { blockers: blockers.length, synthesized_output: structuredClone(d.synthesized_output), quick_brief: d.quick_brief, issues: remaining };

  // Pass as soon as a full review finds nothing blocking. (A fresh extra
  // review after that would always surface some new nit on a long article.)
  if (blockers.length === 0) {
    await save(d, remaining, true);
    log.push(`final: PASS with 0 blocking, ${remaining.length} total`);
    return { passed: true, done: true, remaining, log };
  }

  if (round < maxRounds) {
    // Early rounds fix minor issues too; later rounds touch only blockers, to
    // stop churn (every rewrite risks introducing a new error).
    const toFix = round <= 2
      ? remaining.filter((i) => i.severity !== 'low' || i.kind === 'truncated' || i.kind === 'dash')
      : remaining.filter((i) => blocking(i) || i.kind === 'truncated' || i.kind === 'dash');
    const changed = await applyFixes(d, toFix);
    log.push(`round ${round}: applied fixes to ${changed} field(s)`);
    await save(d, remaining, false, true, best);
    return { passed: false, done: false, remaining, log };
  }

  if (best.blockers < blockers.length) {
    log.push(`reverted to the best earlier version (${best.blockers} blocking instead of ${blockers.length})`);
    d.synthesized_output = best.synthesized_output;
    d.quick_brief = best.quick_brief;
    remaining = best.issues;
    blockers = remaining.filter(blocking);
  }

  // Final round. Last resort when rewriting can't satisfy the fact-checker
  // (typically an unsupported claim that softer wording doesn't fix): REMOVE
  // the flagged material. Removal never adds an error. Only applies when every
  // remaining blocker is removable; otherwise the article fails.
  let passed = false;
  const removal = planRemovals(d.synthesized_output, blockers);
  if (removal) {
    removal.apply();
    d.synthesized_output = sanitizeProseDeep(d.synthesized_output);
    // Re-verify the EXACT post-removal version with the full checker suite, not
    // deterministic checks alone. Deleting a flagged claim can still leave a
    // removal-induced contradiction or an unsupported neighbouring claim that
    // only the model checks catch, so a pass here must reflect a complete review
    // of what will actually publish. (This runs only on the rare last-resort
    // path, so the extra model calls are not on the common round.)
    const recheckModel = await modelIssues(d);
    const postIssues = [...deterministicIssues(d), ...recheckModel];
    const recheckUnavailable = recheckModel.filter((i) => i.path === '@checks');
    remaining = postIssues;
    if (recheckUnavailable.length) {
      // A checker could not run on the removed version — no verdict. Fail closed
      // to human review rather than passing an unverified article.
      log.push(`removal done, but ${recheckUnavailable.length} re-check(s) could not run; no verdict, sending to review`);
    } else if (postIssues.some(blocking)) {
      log.push(`removal still leaves ${postIssues.filter(blocking).length} blocking issue(s) after full re-check`);
    } else {
      passed = true;
      log.push(`removed material that kept failing fact-check and re-verified clean: ${removal.summary}`);
    }
  }
  await save(d, remaining, passed);
  log.push(`final: ${passed ? 'PASS' : 'FAIL'} with ${remaining.filter(blocking).length} blocking, ${remaining.length} total`);
  return { passed, done: true, remaining, log };
}

/** The whole loop in one process (local scripts). The cloud runs rounds as jobs. */
export async function runDossierQa(topic: string, { maxRounds = 6 } = {}): Promise<QaResult> {
  const log: string[] = [];
  let result: QaRoundResult = { passed: false, done: false, remaining: [], log: [] };
  let round = 0;
  for (round = 1; round <= maxRounds && !result.done; round++) {
    result = await runQaRound(topic, round, maxRounds);
    log.push(...result.log);
  }
  return { topic, passed: result.passed, rounds: round - 1, remaining: result.remaining, log };
}

/** inProgress: more rounds are coming, so the article reads as 'running', not failed. */
async function save(d: DossierRow, issues: QaIssue[], passed: boolean, inProgress = false, best?: QaBest): Promise<void> {
  const supabase = createServerSupabaseClient();
  const review = {
    reviewed_at: new Date().toISOString(),
    model: `qa-loop: ${FACT_CHECK_PANEL.map((c) => c.id).join(' + ')} (facts) + gemini (contradictions) + deterministic`,
    overall_quality: passed ? 'high' : issues.some((i) => i.severity === 'high') ? 'low' : 'medium',
    editorial_summary: passed ? 'Passed automated QA.' : `${issues.filter(blocking).length} blocking issue(s) remain.`,
    flags: issues.map((i, n) => ({
      id: `qa${n + 1}`,
      severity: i.severity,
      type: i.kind,
      section: i.path,
      excerpt: i.excerpt ?? '',
      issue: i.issue,
      suggested_fix: i.fix ?? '',
      status: 'pending',
    })),
    status: passed ? 'passed' : inProgress ? 'running' : 'pending_review',
    ...(inProgress ? { started_at: new Date().toISOString(), qa_best: best } : {}),
  };
  const { error } = await supabase.from('topic_dossiers').update({
    synthesized_output: d.synthesized_output,
    quick_brief: d.quick_brief,
    driving_question: d.driving_question,
    editorial_review: review,
    updated_at: new Date().toISOString(),
  }).eq('id', d.id);
  if (error) throw new Error(`QA save failed: ${error.message}`);
}
