/**
 * R113 3: a release made with prepare-release must be the same version the rehearsal runs checked. The plan it
 * builds kept the live plan's hides and edits and added the change's, but had no place for the change's proof
 * quotes, so a real release would have gone to the checker without them. The plan is now built by one function,
 * and the change's proof quotes go into it.
 */
import { describe, expect, it } from 'vitest';
import { buildReleasePlan } from './release-plan';
import { parsePlan } from './reader-plan';

const base = { hides: [{ kind: 'field', path: 'a' }, { kind: 'field', path: 'b' }], edits: [{ kind: 'text', path: 'x', from: '1', to: '2' }], hide_entities: ['e1'], hide_audio: false };
const PQ = [{ claim: 'The bridge opened in 1932', source: 1, quote: 'The bridge opened in 1932 after four years of work.' }];

describe('the release plan (R113 3)', () => {
  it('keeps the live plan and adds the change, as before', () => {
    const p = buildReleasePlan(base, { slug: 's', add_hides: [{ kind: 'field', path: 'c' }], add_edits: [{ kind: 'text', path: 'y', from: '3', to: '4' }], add_hide_entities: ['e2', 'e1'], add_hide_audio: true });
    expect(p.hides).toEqual([...base.hides, { kind: 'field', path: 'c' }]);
    expect(p.edits).toEqual([...base.edits, { kind: 'text', path: 'y', from: '3', to: '4' }]);
    expect(p.hide_entities).toEqual(['e1', 'e2']);
    expect(p.hide_audio).toBe(true);
  });
  it('carries the change\'s proof quotes, which the gate then reads', () => {
    const p = buildReleasePlan(base, { slug: 's', proof_quotes: PQ });
    expect(p.proof_quotes).toEqual(PQ);
    expect(parsePlan(p).proofQuotes).toEqual(PQ);
  });
  it('the change\'s proof quotes replace the live plan\'s (they belong to the new text)', () => {
    const p = buildReleasePlan({ ...base, proof_quotes: [{ claim: 'old sentence', source: 2, quote: 'old words here' }] }, { slug: 's', proof_quotes: PQ });
    expect(p.proof_quotes).toEqual(PQ);
  });
  it('no proof quotes in the change: the live plan\'s stay', () => {
    const old = [{ claim: 'old sentence', source: 2, quote: 'old words here' }];
    expect(buildReleasePlan({ ...base, proof_quotes: old }, { slug: 's' }).proof_quotes).toEqual(old);
    expect(buildReleasePlan(base, { slug: 's' }).proof_quotes).toBeUndefined();
  });
  it('lifting a hide still needs the hide to be there and new text to replace it', () => {
    expect(() => buildReleasePlan(base, { slug: 's', remove_hides: [{ path: 'zzz' }] })).toThrow(/no field hide on zzz/);
    expect(() => buildReleasePlan(base, { slug: 's', remove_hides: [{ path: 'a' }] })).toThrow(/nothing replaces its text/);
    const p = buildReleasePlan(base, { slug: 's', remove_hides: [{ path: 'a' }], add_edits: [{ kind: 'set', path: 'a', to: 'new' }] });
    expect(p.hides).toEqual([{ kind: 'field', path: 'b' }]);
  });
});
