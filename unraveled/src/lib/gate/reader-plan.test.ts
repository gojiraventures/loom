import { describe, expect, it } from 'vitest';
import { NO_PLAN, parsePlan } from './reader-plan';

describe('reader plan', () => {
  it('reads a stored plan', () => {
    expect(parsePlan({ hides: [{ kind: 'field', path: 'how_cultures_describe.Hopi', why: 'missing_citation', reason: 'x' }], edits: [], hide_entities: ['patrick-nunn'], hide_audio: true }))
      .toMatchObject({ hideEntities: ['patrick-nunn'], hideAudio: true, hides: [{ path: 'how_cultures_describe.Hopi' }] });
  });
  it('anything malformed means no plan: the stored report shows', () => {
    expect(parsePlan(null)).toEqual(NO_PLAN);
    expect(parsePlan('x')).toEqual(NO_PLAN);
    expect(parsePlan({ hides: 'x', hide_audio: 'yes' })).toEqual(NO_PLAN);
  });
});

describe('R65 5: the re-checking note comes off when a re-checked page is published', () => {
  it('a plan marks its page as re-checked only with sources_rechecked: true', () => {
    expect(parsePlan({ sources_rechecked: true }).sourcesRechecked).toBe(true);
    expect(parsePlan({ sources_rechecked: 'yes' }).sourcesRechecked).toBe(false);
    expect(parsePlan({}).sourcesRechecked).toBe(false);
    expect(NO_PLAN.sourcesRechecked).toBe(false);
  });
});
