import { describe, expect, it } from 'vitest';
import { formatFor, linkRuleFor, visualTreatmentFor } from './generate';

describe('formatFor', () => {
  it('maps content types to Muse formats', () => {
    expect(formatFor('launch_thread')).toBe('thread');
    expect(formatFor('quote_card')).toBe('static');
    expect(formatFor('primary_findings_carousel')).toBe('carousel');
    expect(formatFor('advocate_skeptic_carousel')).toBe('carousel');
    expect(formatFor('standalone_surprise')).toBe('text_post');
    expect(formatFor('summary_post')).toBe('text_post');
  });
});

describe('visualTreatmentFor — anti-fabrication defaults', () => {
  it('marks pullquotes and plain text posts type_only (never invent a photo)', () => {
    expect(visualTreatmentFor('instagram', 'quote_card')).toBe('type_only');
    expect(visualTreatmentFor('x', 'standalone_surprise')).toBe('type_only');
    expect(visualTreatmentFor('x', 'open_question')).toBe('type_only');
    expect(visualTreatmentFor('facebook', 'discussion_prompt')).toBe('type_only');
  });
  it('allows photographic treatment only for carousels and the thread header', () => {
    expect(visualTreatmentFor('instagram', 'primary_findings_carousel')).toBe('photo');
    expect(visualTreatmentFor('x', 'launch_thread')).toBe('photo');
  });
  it('tags the debate post as a split layout', () => {
    expect(visualTreatmentFor('x', 'debate_post')).toBe('split_advocate_skeptic');
  });
});

describe('linkRuleFor', () => {
  it('routes the link per platform so Muse never guesses', () => {
    expect(linkRuleFor('instagram', 'quote_card')).toBe('link_in_bio');
    expect(linkRuleFor('x', 'standalone_surprise')).toBe('article_url');
    expect(linkRuleFor('facebook', 'summary_post')).toBe('article_url');
    expect(linkRuleFor('facebook', 'link_share')).toBe('article_url');
    expect(linkRuleFor('facebook', 'discussion_prompt')).toBe('none');
    expect(linkRuleFor('facebook', 'tradition_spotlight')).toBe('none');
  });
});
