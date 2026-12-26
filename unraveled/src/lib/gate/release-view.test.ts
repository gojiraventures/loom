import { describe, expect, it } from 'vitest';
import type { Version } from './release';
import { undoWarnings, versionChanges } from './release-view';
import { clean } from './test-report';

const plan = (edits: unknown[] = [], extra: Record<string, unknown> = {}) => ({ hides: [], edits, hide_entities: [], hide_audio: false, ...extra });
const card = { kind: 'person' as const, slug: 'patrick-nunn', name: 'Patrick Nunn', bio: 'Geographer.', context: null };
const v = (p: unknown, cards = [card], audio: string | null = 'Audio script.'): Version => ({ report: { ...clean(), audio_script: audio }, plan: p, cards });

describe('the approval screen lists every change', () => {
  it('lists each changed field with before and after, and nothing for unchanged ones', () => {
    const ch = versionChanges(v(plan()), v(plan([{ kind: 'text', path: 'advocate_case', from: 'deliberate concealment', to: 'concealment' }])));
    expect(ch).toEqual([{ kind: 'text', path: 'advocate_case', where: expect.any(String), before: 'The records show deliberate concealment.[2]', after: 'The records show concealment.[2]' }]);
  });
  it('lists a card hidden, a card reworded, and the audio hidden, with no "+N more"', () => {
    const cards2 = [{ ...card, slug: 'other', name: 'Other', bio: 'Old.' }];
    const ch = versionChanges(v(plan(), [card, ...cards2]), v(plan([], { hide_entities: ['patrick-nunn'], hide_audio: true }), [card, { ...cards2[0], bio: 'New.' }]));
    expect(ch.map((c) => [c.where, c.before, c.after])).toEqual([
      ['Card: Patrick Nunn', 'Geographer.', null],
      ['Card: Other', 'Old.', 'New.'],
      ['Audio overview', 'Audio script.', null],
    ]);
  });
  it('a new report: everything is new', () => {
    expect(versionChanges(null, v(plan())).every((c) => c.before === null)).toBe(true);
  });
});

describe('undo warns before bringing back a claim removed as false', () => {
  const removed = [{ claim: 'Sub-Saharan Africa largely lacks flood myths.', removed_at: '2026-12-25T10:00:00Z' }];
  it('warns when the older page holds the words', () => {
    expect(undoWarnings(removed, '2026-12-26T10:00:00Z', 'Intro. Sub-Saharan Africa largely lacks flood myths. More.')).toEqual([removed[0].claim]);
  });
  it('warns when the claim was removed after the release being undone, even in other words', () => {
    expect(undoWarnings(removed, '2026-12-24T10:00:00Z', 'Flood tales are rare south of the Sahara.')).toEqual([removed[0].claim]);
  });
  it('is quiet when neither applies', () => {
    expect(undoWarnings(removed, '2026-12-26T10:00:00Z', 'Nothing about it here.')).toEqual([]);
  });
});

describe('word difference', () => {
  it('marks only the changed words', async () => {
    const { wordDiff } = await import('./release-view');
    const a = 'excavated in 1857 by Mullooly', b = 'excavated in the 1860s by Mullooly';
    const d = wordDiff(a, b);
    expect(d.filter((p) => p.op !== 'ins').map((p) => p.text).join('')).toBe(a);
    expect(d.filter((p) => p.op !== 'del').map((p) => p.text).join('')).toBe(b);
    expect(d.filter((p) => p.op === 'del').map((p) => p.text).join(' ').split(/\s+/).filter(Boolean)).toEqual(['1857']);
    expect(d.filter((p) => p.op === 'ins').map((p) => p.text).join(' ').split(/\s+/).filter(Boolean)).toEqual(['the', '1860s']);
  });
});
