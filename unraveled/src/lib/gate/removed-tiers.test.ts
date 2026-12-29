import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskModel } from './checker';
import type { GateIssue, GateResult, ReportRow } from './types';

// The full gate is stood in for: these tests are about what happens to a removed-claim hit once the
// gate has (or has not) confirmed the sentence's source supports it.
const supported: { path: string; sentence: string }[] = [];
const gateBlockers: GateIssue[] = [];
vi.mock('./gate', async (orig) => ({
  ...(await orig<typeof import('./gate')>()),
  runGate: vi.fn(async (): Promise<GateResult> => ({ slug: 's', title: 'T', pass: true, blockers: [...gateBlockers], notes: [], ran_at: '', checker_model: null, content_hash: '', supported: [...supported] })),
}));
const { gateVersion, supportedRestatement } = await import('./release');

const CITED = 'The program ran from 1953 to 1964, when the Senate record says it ended.[1]';
const MYTH = 'A popular claim that it ran until 1973 is a myth; the Senate record says 1964.[1]';
const UNCITED = 'The program ran from 1953 to 1964.';
const report = (advocate: string, quickBrief: string | null = null) => ({
  id: '1', topic: 't', slug: 's', title: 'T', published: true,
  synthesized_output: { title: 'T', subtitle: 'S.', executive_summary: 'Intro.', convergence_score: 0, key_findings: [], traditions_analyzed: [], advocate_case: advocate, skeptic_case: '',
    jaw_drop_layers: [], shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
    how_cultures_describe: {}, sources: [{ title: 'Senate report', source_type: 'report', url: 'https://example.org/senate' }] },
  // With an overview, the quick brief is shown once (without one it also stands in as the intro).
  quick_brief: quickBrief, driving_question: null, overview_summary: quickBrief ? 'An overview of the program.' : null, overview_advocate_summary: null, overview_skeptic_summary: null, overview_findings: null,
  narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
}) as unknown as ReportRow;
const version = (advocate: string, cards: { kind: 'person'; slug: string; name: string; bio: string }[] = [], quickBrief: string | null = null) =>
  ({ report: report(advocate, quickBrief), plan: { hides: [], edits: [], hide_entities: [], hide_audio: false }, cards });

/** The removed-claims checker answers every text; `quote` in `id` restates removed claim number 1. */
const restates = (id: string | null, quote = ''): AskModel => async (system, user) => {
  const ids0 = [...user.matchAll(/(card:[\w:-]+)/g)].map((m) => m[1]);
  if (!system.includes('Some claims were removed')) return JSON.stringify({ items: [...new Set(ids0)].map((i) => ({ id: i, verdict: 'supported' })) });
  const ids = [...user.matchAll(/^=== (\S+) \(/gm)].map((m) => m[1]);
  return JSON.stringify({ items: ids.map((i) => ({ id: i, restates: i === id ? [{ quote, removed: '1' }] : [] })) });
};
const noHit = restates(null);
const fetchSource = async () => ({ verdict: 'ok' }) as never;
const run = (advocate: string, removed: Parameters<typeof gateVersion>[1]['removed'], ask: AskModel, full = true, cards: Parameters<typeof version>[1] = []) =>
  gateVersion(version(advocate, cards), { ask, removed, ...(full ? { fetchSource } : {}) }).then((r) => { expect(r.issues.filter((i) => i.check === 'check_could_not_run')).toEqual([]); return r.issues.filter((i) => i.check === 'removed_claim'); });

beforeEach(() => { supported.length = 0; gateBlockers.length = 0; });

describe('removed claims, false tier (Mike, 27 Dec)', () => {
  const removed = [{ claim: 'The program ran until 1973.', tier: 'false' as const }];
  it('stated as fact blocks, even in a cited sentence the gate found supported', async () => {
    supported.push({ path: 'advocate_case', sentence: CITED });
    const hits = await run(CITED, removed, restates('advocate_case', 'ran from 1953 to 1964'));
    expect(hits).toHaveLength(1);
    expect(hits[0].reason).toMatch(/removed as false/);
  });
  it('described as a myth passes (the checker does not count it as restating)', async () => {
    expect(await run(MYTH, removed, noHit)).toEqual([]);
  });
  it('a bare string on the list counts as false', async () => {
    supported.push({ path: 'advocate_case', sentence: CITED });
    expect(await run(CITED, ['The program ran until 1973.'], restates('advocate_case', 'ran from 1953 to 1964'))).toHaveLength(1);
  });
  it('the same words on both lists count as false', async () => {
    supported.push({ path: 'advocate_case', sentence: CITED });
    const both = [{ claim: 'The program ran until 1973.', tier: 'unsupported' as const }, ...removed];
    expect(await run(CITED, both, restates('advocate_case', 'ran from 1953 to 1964'))).toHaveLength(1);
  });
});

describe('removed claims, unsupported tier (Mike, 27 Dec)', () => {
  const removed = [{ claim: 'The program ran from 1953 to 1964.', tier: 'unsupported' as const }];
  it('comes back in a cited sentence the gate confirms its source supports: passes', async () => {
    supported.push({ path: 'advocate_case', sentence: CITED });
    expect(await run(CITED, removed, restates('advocate_case', 'ran from 1953 to 1964'))).toEqual([]);
  });
  it('cited, but the gate did not confirm support: blocks', async () => {
    const hits = await run(CITED, removed, restates('advocate_case', 'ran from 1953 to 1964'));
    expect(hits).toHaveLength(1);
    expect(hits[0].reason).toMatch(/removed as unsupported/);
  });
  it('uncited: blocks', async () => {
    supported.push({ path: 'advocate_case', sentence: UNCITED });
    expect(await run(UNCITED, removed, restates('advocate_case', 'ran from 1953 to 1964'))).toHaveLength(1);
  });
  it('supported somewhere else on the page does not clear it here', async () => {
    supported.push({ path: 'executive_summary', sentence: CITED });
    expect(await run(CITED, removed, restates('advocate_case', 'ran from 1953 to 1964'))).toHaveLength(1);
  });
  it('the checker\'s quote not found word for word: blocks', async () => {
    supported.push({ path: 'advocate_case', sentence: CITED });
    expect(await run(CITED, removed, restates('advocate_case', 'ran between 1953 and 1964'))).toHaveLength(1);
  });
  it('on a card (never source-checked): blocks', async () => {
    const card = { kind: 'person' as const, slug: 'x', name: 'X', bio: 'He ran the program from 1953 to 1964.' };
    expect(await run('Nothing here.', removed, restates('card:person:x', 'ran the program from 1953 to 1964'), true, [card])).toHaveLength(1);
  });
  it('without the full gate (code checks only): blocks', async () => {
    expect(await run(CITED, removed, restates('advocate_case', 'ran from 1953 to 1964'), false)).toHaveLength(1);
  });
});

describe('supportedRestatement', () => {
  it('needs the quote inside one cited, supported sentence of the same field', () => {
    const text = `Intro sentence. ${CITED} Another.`;
    const ok = [{ path: 'advocate_case', sentence: CITED }];
    expect(supportedRestatement('advocate_case', 'ran from 1953 to 1964', text, ok)).toBe(true);
    expect(supportedRestatement('advocate_case', 'Intro sentence', text, ok)).toBe(false);
    expect(supportedRestatement('advocate_case', 'ended. Another', text, ok)).toBe(false);
  });
});

describe('removed claims in the short view (R94 3b)', () => {
  // The quick brief is part of the short view: its sentences are not checked against sources.
  const removed = [{ claim: 'The program ran from 1953 to 1964.', tier: 'unsupported' as const }];
  const short = (ask: AskModel) => gateVersion(version(CITED, [], CITED), { ask, removed, fetchSource });
  it('the same sentence, confirmed in the full report: passes in the short view', async () => {
    supported.push({ path: 'advocate_case', sentence: CITED });
    const r = await short(restates('@quick_brief', 'ran from 1953 to 1964'));
    expect(r.issues.filter((i) => i.check === 'removed_claim')).toEqual([]);
  });
  it('not confirmed anywhere: blocks', async () => {
    const r = await short(restates('@quick_brief', 'ran from 1953 to 1964'));
    expect(r.issues.filter((i) => i.check === 'removed_claim')).toHaveLength(1);
  });
  it('a different sentence confirmed in the full report does not clear it', async () => {
    supported.push({ path: 'advocate_case', sentence: 'The Senate record says it ended in 1964.[1]' });
    const r = await gateVersion(version('The Senate record says it ended in 1964.[1]', [], CITED), { ask: restates('@quick_brief', 'ran from 1953 to 1964'), removed, fetchSource });
    expect(r.issues.filter((i) => i.check === 'removed_claim')).toHaveLength(1);
  });
  it('the full report\'s sentence goes to sign-off (unreadable source): the short view\'s goes with it', async () => {
    gateBlockers.push({ check: 'check_could_not_run', path: 'advocate_case', where: 'Case for', reason: 'source [1] could not be read: the site refused access (HTTP 403)', excerpt: 'The program ran from 1953 to 1964, when the Senate record says it ended.' });
    const r = await short(restates('@quick_brief', 'ran from 1953 to 1964'));
    expect(r.issues.filter((i) => i.check === 'removed_claim')).toEqual([]);
    expect(r.unread).toHaveLength(2);
    expect(r.unread[1].key).toMatch(/^removed_claim\|@quick_brief\|/);
    expect(r.unread[1].source).toMatch(/repeated in Quick brief/);
  });
  it('a full-report field (not the short view) still needs its own sentence confirmed', async () => {
    supported.push({ path: 'executive_summary', sentence: CITED });
    expect(await run(CITED, removed, restates('advocate_case', 'ran from 1953 to 1964'))).toHaveLength(1);
  });
  it('the false tier is unchanged in the short view: blocks even when confirmed elsewhere', async () => {
    supported.push({ path: 'advocate_case', sentence: CITED });
    const r = await gateVersion(version(CITED, [], CITED), { ask: restates('@quick_brief', 'ran from 1953 to 1964'), removed: [{ claim: 'The program ran until 1973.', tier: 'false' }], fetchSource });
    expect(r.issues.filter((i) => i.check === 'removed_claim')).toHaveLength(1);
  });
});
