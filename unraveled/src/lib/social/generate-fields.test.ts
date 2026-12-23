import { describe, expect, it } from 'vitest';
import { cleanHashtags, ensureHeadlineFirst, formatFor, linkRuleFor, toSentenceCase, visualTreatmentFor } from './generate';

describe('formatFor', () => {
  it('maps content types to Muse formats, including v4 types', () => {
    expect(formatFor('launch_thread')).toBe('thread');
    expect(formatFor('quote_card')).toBe('static');
    expect(formatFor('primary_findings_carousel')).toBe('carousel');
    expect(formatFor('reel_script')).toBe('video');
    expect(formatFor('data_viz')).toBe('data_viz');
    expect(formatFor('person_card')).toBe('person_card');
    expect(formatFor('institution_card')).toBe('institution_card');
    expect(formatFor('summary_post')).toBe('text_post');
  });
});

describe('visualTreatmentFor — anti-fabrication defaults', () => {
  it('never fabricates a real face/building: person/institution cards are type_only', () => {
    expect(visualTreatmentFor('facebook', 'person_card')).toBe('type_only');
    expect(visualTreatmentFor('facebook', 'institution_card')).toBe('type_only');
  });
  it('marks pullquotes and plain text posts type_only', () => {
    expect(visualTreatmentFor('instagram', 'quote_card')).toBe('type_only');
    expect(visualTreatmentFor('x', 'standalone_surprise')).toBe('type_only');
    expect(visualTreatmentFor('x', 'open_question')).toBe('type_only');
  });
  it('allows photo for carousels, thread header and reel; chart for data_viz; split for debate', () => {
    expect(visualTreatmentFor('instagram', 'primary_findings_carousel')).toBe('photo');
    expect(visualTreatmentFor('x', 'launch_thread')).toBe('photo');
    expect(visualTreatmentFor('instagram', 'reel_script')).toBe('photo');
    expect(visualTreatmentFor('instagram', 'data_viz')).toBe('chart');
    expect(visualTreatmentFor('x', 'debate_post')).toBe('split_advocate_skeptic');
  });
});

describe('linkRuleFor', () => {
  it('routes the link per platform', () => {
    expect(linkRuleFor('instagram', 'quote_card')).toBe('link_in_bio');
    expect(linkRuleFor('x', 'standalone_surprise')).toBe('article_url');
    expect(linkRuleFor('facebook', 'summary_post')).toBe('article_url');
    expect(linkRuleFor('facebook', 'discussion_prompt')).toBe('none');
  });
});

describe('cleanHashtags — myth-framing hygiene', () => {
  it('strips myth/legend/folklore tags and caps at 5', () => {
    expect(cleanHashtags('instagram', ['#Mythology', '#BookOfEnoch', '#Legend', '#DeadSeaScrolls', '#Folklore', '#History', '#Canon', '#Extra']))
      .toEqual(['#BookOfEnoch', '#DeadSeaScrolls', '#History', '#Canon', '#Extra']);
  });
  it('adds # prefix, dedupes case-insensitively', () => {
    expect(cleanHashtags('instagram', ['BookOfEnoch', '#bookofenoch', 'Qumran'])).toEqual(['#BookOfEnoch', '#Qumran']);
  });
  it('returns [] for Facebook always', () => {
    expect(cleanHashtags('facebook', ['#BiblicalHistory'])).toEqual([]);
  });
});

describe('toSentenceCase — house voice, preserves proper nouns', () => {
  const proper = new Set(['enoch', 'azazel', 'esther', 'qumran', 'tertullian', 'ethiopia', 'watchers']);
  it('lowercases Title Case common words but keeps proper nouns and the first word', () => {
    expect(toSentenceCase('In 1 Enoch, an Angel Named Azazel Teaches Humanity to Forge Weapons', proper))
      .toBe('In 1 Enoch, an angel named Azazel teaches humanity to forge weapons');
  });
  it('re-capitalizes after a sentence break', () => {
    expect(toSentenceCase('Eleven Copies of Enoch at Qumran. Not One of Esther.', proper))
      .toBe('Eleven copies of Enoch at Qumran. Not one of Esther.');
  });
  it('fixes a stray mid-sentence capital even when the headline is mostly lowercase', () => {
    expect(toSentenceCase('1 Enoch names the Watchers who Taught humans metalwork and enchantments', proper))
      .toBe('1 Enoch names the Watchers who taught humans metalwork and enchantments');
  });
  it('leaves a clean sentence-case headline untouched (proper nouns preserved)', () => {
    const s = 'In Ethiopia, 1 Enoch was never a lost book.';
    expect(toSentenceCase(s, proper)).toBe(s);
  });
});

describe('ensureHeadlineFirst', () => {
  it('prepends the headline when the copy does not open with it', () => {
    const r = ensureHeadlineFirst('Count the scrolls and the Bible looks less inevitable.', 'Eleven copies of Enoch at Qumran. Not one of Esther.');
    expect(r.startsWith('Eleven copies of Enoch at Qumran. Not one of Esther.')).toBe(true);
    expect(r).toContain('Count the scrolls');
  });
  it('leaves copy alone when it already opens with the headline in the right case', () => {
    const copy = 'Eleven copies of Enoch at Qumran. Not one of Esther. The rest follows.';
    expect(ensureHeadlineFirst(copy, 'Eleven copies of Enoch at Qumran. Not one of Esther.')).toBe(copy);
  });
  it('rewrites a Title Case leading line to the sentence-cased headline', () => {
    const copy = 'Eleven Copies Of Enoch At Qumran. The rest follows.';
    expect(ensureHeadlineFirst(copy, 'Eleven copies of Enoch at Qumran.'))
      .toBe('Eleven copies of Enoch at Qumran. The rest follows.');
  });
  it('is a no-op with an empty headline', () => {
    expect(ensureHeadlineFirst('body text', '')).toBe('body text');
  });
});
