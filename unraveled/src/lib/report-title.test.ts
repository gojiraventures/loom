import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { reportTitle } from './report-title';

describe('one title per report, everywhere (Mike, 25 Dec)', () => {
  it("the report's own title wins over the dossier title column", () => {
    expect(reportTitle({ report_title: 'Tartaria: The Map Label That Became a Myth', title: 'Tartaria: The Empire That Never Was — and the Real History That Made the Myth Possible', topic: 'Tartaria' }))
      .toBe('Tartaria: The Map Label That Became a Myth');
    expect(reportTitle({ synthesized_output: { title: 'A  Title ' }, title: 'Old' })).toBe('A Title');
    expect(reportTitle({ title: null, topic: 'Topic only' })).toBe('Topic only');
  });

  it.each([
    'src/lib/topics.ts', 'src/lib/people.ts', 'src/lib/institutions.ts', 'src/app/api/search/route.ts',
    'src/app/topics/[slug]/page.tsx', 'src/app/api/muse/visual-qa/route.ts', 'src/app/api/muse/visual-brief/route.ts',
    'src/app/api/muse/motion-brief/route.ts', 'src/lib/social/idea-engine.ts',
  ])('%s takes the title from reportTitle()', (f) => {
    const src = readFileSync(f, 'utf8');
    expect(src).toMatch(/reportTitle\(/);
    expect(src).not.toMatch(/title: d\.title \?\? d\.topic|dossier\.title \?\? topic\)|\(d\.title as string\) \?\? \(d\.topic as string\)|\(dossier\?\.title as string\)/);
  });
});
