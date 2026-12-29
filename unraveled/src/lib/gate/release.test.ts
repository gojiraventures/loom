import { describe, expect, it } from 'vitest';
import { splitUnread } from './release';
import { ARCHIVE_NOT_READABLE, NO_ARCHIVE } from './fetch-notes';

describe('a claim whose source could not be read goes to Mike, not to "blocked"', () => {
  const sources = [{ title: 'Diocese', author: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Diocese' }, { title: 'Krautheimer', url: null }];
  it('becomes a sign-off with the source named and linked', () => {
    const r = splitUnread([{ check: 'check_could_not_run', path: 'advocate_case', where: 'Case for', excerpt: 'A bishop\'s diocese usually followed a city.', reason: 'source [1] could not be read: HTTP 403' }], sources);
    expect(r.issues).toEqual([]);
    expect(r.unread).toEqual([{ key: expect.any(String), claim: 'A bishop\'s diocese usually followed a city.', source: 'Diocese, Wikipedia', url: 'https://en.wikipedia.org/wiki/Diocese', passage: null }]);
  });
  it('an abstract-only source counts as unreadable: Mike signs the claim off', () => {
    const r = splitUnread([{ check: 'check_could_not_run', path: 'p', where: 'p', excerpt: 'Claim.', reason: "source [1]: only the abstract is readable, so we can't confirm this (not the same as unsupported)" }], sources);
    expect([r.issues.length, r.unread.length]).toEqual([0, 1]);
  });
  it('stays a blocker when a checker call failed, or one cited source was read and failed', () => {
    const r = splitUnread([
      { check: 'check_could_not_run', path: 'x', where: 'x', reason: 'checking source [1] failed: timeout' },
      { check: 'check_could_not_run', path: 'y', where: 'y', reason: 'source [2] could not be read: no link; source [1]: unsure' },
      { check: 'unsupported_claim', path: 'z', where: 'z', reason: 'Source [1]: says 1860s' },
    ], sources);
    expect(r.unread).toEqual([]);
    expect(r.issues.map((i) => i.path)).toEqual(['x', 'y', 'z']);
  });
});

import { checkChangeConflicts } from './checker';
import { batchesOf } from './gate';
import { changeNeedles, judgeChange, touchesChange, worstFirst } from './release';
import type { GateIssue } from './types';

// The gate rule for a change (Mike, 26 Dec).
describe('what blocks a change to a live report', () => {
  const changed = [{ id: 'jaw_drop_layers.1.evidence_hook', label: 'Finding 2 pull quote', before: 'Leviathan means the coiled one.', after: 'Leviathan is closely tied to Lotan; what the name means is uncertain.' }];
  const issue = (check: GateIssue['check'], path: string, reason = 'x', excerpt?: string): GateIssue => ({ check, path, where: path, reason, excerpt });
  const clean = { status: 'checked' as const, problems: [] };
  const base = (o: Partial<Parameters<typeof judgeChange>[0]>) => judgeChange({ isNewReport: false, changed, runs: [[], []], baseline: [], conflicts: clean, softFails: [], ...o });

  it('a problem in the changed text blocks, even if only the second run finds it', () => {
    const r = base({ runs: [[], [issue('heading_mismatch', 'jaw_drop_layers.1.evidence_hook', 'The text does not call Baal a storm god.')]] });
    expect(r.verdict).toBe('fail');
  });
  it('changed text that contradicts untouched text blocks (fresh conflict check)', () => {
    const r = base({ conflicts: { status: 'checked', problems: [{ kind: 'contradiction', id: changed[0].id, where: 'Quick brief', changed_quote: 'closely tied to Lotan', other_quote: 'has nothing to do with Lotan', reason: 'The quick brief says the opposite.', verified: true }] } });
    expect([r.verdict, r.newFailures[0].check]).toEqual(['fail', 'change_conflict']);
  });
  it('untouched text that still relies on what the change removed blocks', () => {
    const r = base({ conflicts: { status: 'checked', problems: [{ kind: 'dangling', id: changed[0].id, where: 'Audio script', changed_quote: 'Leviathan means the coiled one', other_quote: 'whose name, as we saw, means the coiled one', reason: 'The audio still gives the removed meaning.', verified: true }] } });
    expect([r.verdict, r.newFailures[0].check]).toEqual(['fail', 'dangling_reference']);
  });
  it('a conflict check that could not finish, or quotes that cannot be found, blocks', () => {
    expect(base({ conflicts: { status: 'unsure', problems: [] } }).verdict).toBe('could_not_run');
    expect(base({ conflicts: null }).verdict).toBe('could_not_run');
    expect(base({ conflicts: { status: 'checked', problems: [{ kind: 'contradiction', id: changed[0].id, where: 'x', changed_quote: 'not there', other_quote: 'nor here', reason: 'r', verified: false }] } }).verdict).toBe('could_not_run');
  });
  it('old problems in untouched text, including checks that could not run there, do not block; they are listed worst first', () => {
    const old = [issue('uncited_fact', 'executive_summary'), issue('check_could_not_run', 'advocate_case', 'source [6] could not be read'), issue('numbers_wrong', '@quick_brief', 'dates disagree')];
    const r = base({ runs: [old.slice(0, 2), [old[2]]], baseline: [old[1]] });
    expect(r.verdict).toBe('improves');
    expect(r.stillOpen.map((i) => i.check)).toEqual(['numbers_wrong', 'uncited_fact', 'check_could_not_run']);
  });
  it('a check that could not run on the changed text blocks', () => {
    expect(base({ runs: [[issue('check_could_not_run', changed[0].id, 'Heading/quote check failed: timeout')], []] }).verdict).toBe('could_not_run');
  });
  it('a problem elsewhere that quotes the changed text is the change\'s problem', () => {
    const r = base({ runs: [[issue('numbers_wrong', '@quick_brief', 'Conflict: "what the name means is uncertain" vs "the name means coiled"')], []] });
    expect(r.verdict).toBe('fail');
  });
  it('a short quoted phrase shared with the change (e.g. "dragon bones") does not make an untouched problem the change\'s', () => {
    const ch = [{ id: 'jaw_drop_layers.4.evidence_hook', label: 'Finding 5 pull quote', before: 'x', after: "The 'dragon bones' sold by Chinese apothecaries were real mineralized bones and teeth." }];
    const r = judgeChange({ isNewReport: false, changed: ch, runs: [[issue('uncited_fact', '@origin_context', 'Makes a specific claim a reader would rely on, with no citation.', 'Similar stories surfaced from China, where apothecaries had been grinding up "dragon bones" for centuries.')]], baseline: [], conflicts: clean, softFails: [] });
    expect(r.verdict).toBe('improves');
  });
  it('fixed: old problems in the changed text that are gone', () => {
    const r = base({ baseline: [issue('overstated', changed[0].id, 'asserts an uncertain etymology')] });
    expect(r.fixed.map((i) => i.check)).toEqual(['overstated']);
  });
  it('a new report still needs a full pass: every problem blocks', () => {
    expect(judgeChange({ isNewReport: true, changed, runs: [[issue('uncited_fact', 'executive_summary')]], baseline: [], conflicts: null, softFails: [] }).verdict).toBe('fail');
  });
  it('worst first puts false or contradictory problems on top', () => {
    expect(worstFirst([issue('garbled_text', 'a'), issue('unsupported_claim', 'b'), issue('uncited_fact', 'c')]).map((i) => i.check)).toEqual(['unsupported_claim', 'uncited_fact', 'garbled_text']);
  });
});

describe('steadier checker runs', () => {
  it('changed sections get a question of their own', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    expect(batchesOf(items, 2, (x) => x, (p) => p === 'c')).toEqual([['c'], ['a', 'b'], ['d', 'e']]);
  });
  it('a question that contains changed text is recognised as being about the change', () => {
    const n = changeNeedles([{ id: 'x', label: 'x', before: 'Old sentence that was there before the change.', after: 'Leviathan is closely tied to Lotan, a sea serpent defeated by Baal.' }]);
    expect(n.some((s) => `Claim: Leviathan is closely tied to Lotan, a sea serpent defeated by Baal. Passages...`.includes(s))).toBe(true);
  });
  it('the conflict check keeps only quotes it can find, and names the changed piece even by its label', async () => {
    const page = [{ label: 'Quick brief', text: 'Leviathan has nothing to do with Lotan, scholars agree.' }];
    const reply = JSON.stringify({ status: 'checked', problems: [
      { kind: 'contradiction', id: 'Finding 2 pull quote', changed_quote: 'closely tied to Lotan', other_quote: 'nothing to do with Lotan', where: 'Quick brief', reason: 'opposite' },
      { kind: 'contradiction', id: 'p', changed_quote: 'invented words', other_quote: 'also invented', where: 'x', reason: 'made up' } ] });
    const r = await checkChangeConflicts(async () => reply, [{ id: 'p', label: 'Finding 2 pull quote', before: 'Leviathan means the coiled one.', after: 'Leviathan is closely tied to Lotan.' }], page);
    expect(r.problems.map((p) => [p.id, p.verified])).toEqual([['p', true], ['p', false]]);
  });
});

import { sentencePieces } from './release';

describe('only the sentences a change wrote count as the change (found on the Dragon run, 26 Dec)', () => {
  const before = 'Old claim one stays here. The philological case is unambiguous and disputed. Old claim three stays too.';
  const after = 'Old claim one stays here. The philological links are unambiguous, and the root is shared.[19] Old claim three stays too.';
  it('a changed section becomes just its changed sentences', () => {
    expect(sentencePieces([{ id: 'skeptic_case', label: 'Case against', before, after }])).toEqual([
      { id: 'skeptic_case', label: 'Case against', before: 'The philological case is unambiguous and disputed.', after: 'The philological links are unambiguous, and the root is shared.[19]' }]);
  });
  it('an old, unchanged sentence in a changed section is an old problem, not the change\'s', () => {
    const pieces = sentencePieces([{ id: 'skeptic_case', label: 'Case against', before, after }]);
    const old: GateIssue = { check: 'uncited_fact', path: 'skeptic_case', where: 'Case against', reason: 'Makes a specific claim a reader would rely on, with no citation.', excerpt: 'Old claim three stays too.' };
    const mine: GateIssue = { check: 'uncited_fact', path: 'skeptic_case', where: 'Case against', reason: 'Makes a specific claim a reader would rely on, with no citation.', excerpt: 'The philological links are unambiguous, and the root is shared.' };
    const r = judgeChange({ isNewReport: false, changed: pieces, runs: [[old, mine]], baseline: [], conflicts: { status: 'checked', problems: [] }, softFails: [] });
    expect(r.newFailures.map((i) => i.excerpt)).toEqual([mine.excerpt]);
    expect(r.stillOpen.map((i) => i.excerpt)).toEqual([old.excerpt]);
  });
});

describe('more precise attribution (Dragon run 2, 26 Dec)', () => {
  const pieces = [{ id: '@overview_summary', label: 'Intro (overview)', before: 'In China, dinosaur fossils became "dragon bones" used as medicine.', after: 'In China, fossils were sold as "dragon bones" for medicine.' }];
  it('a problem with no excerpt but quoting only an unchanged sentence of a changed section is old', () => {
    const v: GateIssue = { check: 'versions_disagree', path: '@overview_summary', where: 'Intro (overview)', reason: 'The summary states a causal link the report says is unproven. Short version: "In Australia, memories of real seven-meter lizards became giant serpent legends.". Full report: "These are unproven."' };
    const r = judgeChange({ isNewReport: false, changed: pieces, runs: [[v]], baseline: [], conflicts: { status: 'checked', problems: [] }, softFails: [] });
    expect(r.verdict).toBe('improves');
  });
  it('a problem with no excerpt and no quotes in a changed section still counts as the change\'s (fail safe)', () => {
    const v: GateIssue = { check: 'unclear_intro', path: '@overview_summary', where: 'Intro (overview)', reason: 'A new reader cannot tell when.' };
    expect(judgeChange({ isNewReport: false, changed: pieces, runs: [[v]], baseline: [], conflicts: { status: 'checked', problems: [] }, softFails: [] }).verdict).toBe('fail');
  });
  it('the conflict check is told why a piece was removed', async () => {
    let seen = '';
    await checkChangeConflicts(async (_s, u) => { seen = u; return '{"status":"checked","problems":[]}'; },
      [{ id: '@overview_findings.0', label: 'Overview finding 1', before: 'Klagenfurt text.', after: null, why: 'hidden because it sat under the wrong finding, not because it is false' }], [{ label: 'Intro', text: 'x' }]);
    expect(seen).toContain('WHY REMOVED: hidden because it sat under the wrong finding, not because it is false');
  });
});

describe('citation numbers inside a changed sentence (found on Dragon, 27 Dec)', () => {
  it('a problem quoted without them is still the change\'s problem', () => {
    const after = "The Hebrew 'tehom' is a cognate of the Akkadian word for the sea that became Tiamat's name;[19][24] whether Genesis echoes the Babylonian story is disputed.[20]";
    const i = { check: 'unsupported_claim', path: 'advocate_case', where: 'Case for', reason: 'Source [19]: does not say this.',
      excerpt: "The Hebrew 'tehom' is a cognate of the Akkadian word for the sea that became Tiamat's name; whether Genesis echoes the Babylonian story is disputed." } as GateIssue;
    expect(touchesChange(i, [{ id: 'advocate_case', label: 'Case for', before: null, after }])).toBe(true);
  });
  it('an untouched sentence in the same section still stays old', () => {
    const i = { check: 'uncited_fact', path: 'advocate_case', where: 'Case for', reason: 'No citation.', excerpt: 'Snakes are genuinely universal in human experience.' } as GateIssue;
    expect(touchesChange(i, [{ id: 'advocate_case', label: 'Case for', before: null, after: "Tehom is a cognate of tiāmtum;[19] the rest is debated.[20]" }])).toBe(false);
  });
});

describe('renumbered citations are not a change (Mike, 27 Dec: removing a source renumbers the rest)', () => {
  const before = [{ title: 'A' }, { title: 'Invented' }, { title: 'B' }, { title: 'C' }];
  const after = [{ title: 'A' }, { title: 'B' }, { title: 'C' }];
  it('a sentence whose citations point to the same works is unchanged', () => {
    const p = sentencePieces([{ id: 'x', label: 'X', before: 'Bots are common.[3] Humans remain.[4]', after: 'Bots are common.[2] Humans remain.[3]' }], { before, after });
    expect(p).toEqual([]);
  });
  it('a sentence now citing a different work is changed', () => {
    const p = sentencePieces([{ id: 'x', label: 'X', before: 'Bots are common.[3]', after: 'Bots are common.[1]' }], { before, after });
    expect(p).toHaveLength(1);
  });
  it('a sentence that cited the removed work is changed', () => {
    const p = sentencePieces([{ id: 'x', label: 'X', before: 'It is unfalsifiable.[2] Bots are common.[3]', after: 'Bots are common.[2]' }], { before, after });
    expect(p).toEqual([{ id: 'x', label: 'X', before: 'It is unfalsifiable.[2]', after: null }]);
  });
});

describe("splitUnread with the fetcher's archive notes (proposal, 29 Dec)", () => {
  const src = [{ title: 'A' }, { title: 'B', url: 'https://b' }];
  const mk = (reason: string): GateIssue => ({ check: 'check_could_not_run', path: 'p', where: 'w', excerpt: 'A claim.', reason });
  it('an unreadable source with either archive note goes to Mike for sign-off', () => {
    for (const note of [ARCHIVE_NOT_READABLE, NO_ARCHIVE]) {
      const o = splitUnread([mk(`source [2] could not be read: the site refused access (HTTP 403)${note}`)], src);
      expect(o.unread).toHaveLength(1); expect(o.issues).toHaveLength(0);
    }
  });
  it('two unreadable sources, each with its note, still go to sign-off', () => {
    const o = splitUnread([mk(`source [1] could not be read: x${NO_ARCHIVE}; source [2] could not be read: y${ARCHIVE_NOT_READABLE}`)], src);
    expect(o.unread).toHaveLength(1); expect(o.issues).toHaveLength(0);
  });
  it('an unreadable source followed by an unknown reason stays a blocker', () => {
    const o = splitUnread([mk(`source [1] could not be read: x${ARCHIVE_NOT_READABLE}; the checker failed`)], src);
    expect(o.issues).toHaveLength(1); expect(o.unread).toHaveLength(0);
  });
  it('a claim where one source was read and failed stays a blocker', () => {
    const o = splitUnread([mk(`source [1] could not be read: x${NO_ARCHIVE}; source [2]: does not mention the flood`)], src);
    expect(o.issues).toHaveLength(1); expect(o.unread).toHaveLength(0);
  });
  it('a failed model call stays a blocker', () => {
    expect(splitUnread([mk('The checker could not tell whether this uncited sentence is a factual claim.')], src).issues).toHaveLength(1);
  });
  it('the notes are the exact strings the fetcher writes', () => {
    expect(ARCHIVE_NOT_READABLE).toBe('; the archived copy was not readable either');
    expect(NO_ARCHIVE).toBe('; no archived copy exists');
  });
});
