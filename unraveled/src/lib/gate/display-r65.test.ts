import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const page = readFileSync('src/app/topics/[slug]/page.tsx', 'utf8');
const cta = readFileSync('src/components/topic/SignupCTA.tsx', 'utf8');

describe('R65 4: three display changes', () => {
  it('the full view keeps the paragraph breaks inside a finding', () => {
    expect(page).toMatch(/<Paras text=\{layer\.content\}[^>]*cited="always"/);
    expect(page).not.toMatch(/<CitedText text=\{layer\.content\} \/>/);
  });
  it('the evidence heading is "What We Found", with no second line', () => {
    expect(page).toMatch(/What We Found/);
    expect(page).not.toMatch(/What Should Surprise You|Ordered by how difficult each finding is to explain away/);
  });
  it('the short view promises a timeline only when the page shows one', () => {
    expect(cta).toMatch(/hasTimeline/);
    expect(cta).not.toMatch(/bullets\.push\('full debate', 'timeline', 'every source'\)/);
    expect(page).toMatch(/<SignupCTA[\s\S]{0,400}hasTimeline=\{showTimeline\}/);
  });
});

describe('R65 5: the re-checking note', () => {
  it('shows unless the published plan says its sources were re-checked', () => {
    expect(page).toMatch(/!plan\.sourcesRechecked && \(/);
    expect(page).toMatch(/re-checking every source in this report/);
  });
});
