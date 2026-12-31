/**
 * R130 3 (Mike chose R130, 31 Dec): a fault the checker found is asked one more question: would it mislead a reader
 * about something that matters? If not, it is noted and doesn't block. Fabricated, wrong-source and self-contradiction
 * faults, and checks that could not run, keep blocking exactly as now, and are never asked. One call for all.
 */
import { describe, expect, it } from 'vitest';
import { ALWAYS_BLOCKS, ASKED, sortByWhatMatters, withMatters, MATTERS_SYSTEM } from './matters';
import type { GateIssue } from './types';
import type { RunResult } from './release';

const issue = (check: GateIssue['check'], reason = 'r', excerpt = 'The sentence.'): GateIssue => ({ check, path: 'p', where: 'Somewhere', reason, excerpt });
function model(reply: unknown) {
  const calls: string[] = [];
  return { calls, ask: async (_s: string, u: string) => { calls.push(u); return typeof reply === 'string' ? reply : JSON.stringify(reply); } };
}

describe('which faults are asked (R130 3)', () => {
  it('fabricated, wrong source, contradicting itself and could-not-run keep blocking and are never asked', () => {
    for (const c of ['unsupported_claim', 'not_found', 'wrong_source', 'citation_mismatch', 'citation_not_found', 'contradicted_by_source', 'change_conflict', 'dangling_reference', 'versions_disagree', 'removed_claim', 'check_could_not_run'] as const) {
      expect(ALWAYS_BLOCKS.has(c), c).toBe(true);
      expect(ASKED.has(c), c).toBe(false);
    }
  });
  it('the checker\'s judgement faults are asked; code checks are not (yet)', () => {
    for (const c of ['uncited_fact', 'overstated', 'numbers_wrong', 'heading_mismatch', 'unclear_intro', 'off_topic', 'not_in_report'] as const) expect(ASKED.has(c), c).toBe(true);
    for (const c of ['citation_position', 'missing_link', 'cut_off', 'leaked_notes'] as const) expect(ASKED.has(c), c).toBe(false);
  });
});

describe('the question (R130 3)', () => {
  it('one call for all the asked faults; the ones that do not matter are noted with why, the rest block', async () => {
    const m = model({ items: [{ id: '1', matters: false, why: 'rounding: 23 m against 22.9 m' }, { id: '2', matters: true, why: 'wrong year changes the order of events' }] });
    const r = await sortByWhatMatters(m.ask, [issue('numbers_wrong', 'says 23 m, source 22.9 m'), issue('numbers_wrong', 'says 1964, source 1946'), issue('wrong_source')]);
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0]).not.toContain('wrong_source');
    expect(r.noted).toEqual([expect.objectContaining({ check: 'numbers_wrong', why: 'rounding: 23 m against 22.9 m' })]);
    expect(r.blocking.map((i) => i.check)).toEqual(['numbers_wrong', 'wrong_source']);
  });
  it('no asked fault: no call', async () => {
    const m = model({});
    const r = await sortByWhatMatters(m.ask, [issue('wrong_source'), issue('citation_position')]);
    expect(m.calls).toHaveLength(0);
    expect(r.blocking).toHaveLength(2);
  });
  it('a missing answer, a "maybe" or an unreadable reply blocks: only a plain "does not matter" is noted', async () => {
    const two = [issue('overstated'), issue('uncited_fact')];
    expect((await sortByWhatMatters(model({ items: [{ id: '1', matters: 'maybe' }] }).ask, two)).blocking).toHaveLength(2);
    expect((await sortByWhatMatters(model('not json at all').ask, two)).blocking).toHaveLength(2);
    expect((await sortByWhatMatters(async () => { throw new Error('down'); }, two)).blocking).toHaveLength(2);
  });
  it('the question names what always matters, and says small doubts are accepted and doubts that matter block', () => {
    for (const w of [/false/, /opposite of the source/, /stronger than the source/, /name, date or number/, /unfair to a person or a faith/, /health/, /in doubt/i]) expect(MATTERS_SYSTEM).toMatch(w);
  });
});

describe('the verdict with the noted faults taken out (R130 3)', () => {
  const base = (over: Partial<RunResult>): RunResult => ({ verdict: 'fail', fixed: [], newFailures: [], stillOpen: [], softFails: [], ...over });
  it('a live report whose only new faults are small now "improves" (or passes); the faults are kept as noted', () => {
    const r = withMatters(base({ newFailures: [issue('overstated')], stillOpen: [issue('missing_link')] }), { blocking: [], noted: [{ ...issue('overstated'), why: 'small' }] }, false);
    expect(r).toMatchObject({ verdict: 'improves', newFailures: [], noted: [expect.objectContaining({ why: 'small' })] });
    expect(withMatters(base({ newFailures: [issue('overstated')] }), { blocking: [], noted: [{ ...issue('overstated'), why: 'small' }] }, false).verdict).toBe('pass');
  });
  it('anything left that matters still fails; a check that could not run still says so', () => {
    expect(withMatters(base({}), { blocking: [issue('numbers_wrong')], noted: [] }, false).verdict).toBe('fail');
    expect(withMatters(base({}), { blocking: [issue('check_could_not_run')], noted: [] }, false).verdict).toBe('could_not_run');
  });
  it('a new report passes only with nothing blocking', () => {
    expect(withMatters(base({}), { blocking: [], noted: [{ ...issue('overstated'), why: 'small' }] }, true).verdict).toBe('pass');
  });
});

describe('uncited sentences (R131 1)', () => {
  it('the question says an uncited sentence is small only if it joins or repeats; anything new matters', () => {
    expect(MATTERS_SYSTEM).toMatch(/uncited/i);
    expect(MATTERS_SYSTEM).toMatch(/joins sentences or repeats what a cited sentence beside it says/);
    expect(MATTERS_SYSTEM).toMatch(/new name, number, date, event or cause/);
  });
  it('the step sees the sentences just before and after the faulty one', async () => {
    const m = model({ items: [] });
    await sortByWhatMatters(m.ask, [issue('uncited_fact', 'Makes a specific claim a reader would rely on, with no citation.', 'In 1931 a second team confirmed the layer.')],
      () => ({ before: 'Woolley dug at Ur in 1929 [3].', after: 'The layer was 3 metres thick [3].' }));
    expect(m.calls[0]).toContain('BEFORE: Woolley dug at Ur in 1929 [3].');
    expect(m.calls[0]).toContain('AFTER: The layer was 3 metres thick [3].');
  });
  it('without context nothing breaks', async () => {
    const m = model({ items: [] });
    await sortByWhatMatters(m.ask, [issue('uncited_fact')]);
    expect(m.calls[0]).not.toContain('BEFORE:');
  });
});


import { neighboursIn } from './release';
import { clean } from './test-report';
describe('the neighbours come from the version itself (R131 1)', () => {
  it('finds the sentences around a fault in its field', () => {
    const r = clean();
    r.synthesized_output.advocate_case = 'Woolley dug at Ur in 1929.[3] In 1931 a second team confirmed the layer. The layer was 3 metres thick.[3]';
    const at = neighboursIn({ report: r, plan: null, cards: [] })({ check: 'uncited_fact', path: 'advocate_case', where: 'Case for', reason: 'r', excerpt: 'In 1931 a second team confirmed the layer.' });
    expect(at).toEqual({ before: 'Woolley dug at Ur in 1929.[3]', after: 'The layer was 3 metres thick.[3]' });
  });
});
