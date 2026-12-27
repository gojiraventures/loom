import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TopFindings } from './TopFindings';

// Mike, 27 Dec: a hidden heading or pull quote leaves no empty box; a hidden overview explanation
// falls back to the finding's own text.
describe('the short page after hides', () => {
  const layers = [
    { level: 1, title: '', content: 'First finding text. Second sentence.', evidence_hook: '' },
    { level: 2, title: 'Second heading', content: 'Other finding text.', evidence_hook: 'A pull quote.' },
  ] as never;
  const html = renderToStaticMarkup(<TopFindings layers={layers} slug="s" overviewExplanations={[null as never, 'Explanation two.']} findingConnectors={[null as never]} />);
  it('a hidden heading renders no empty heading', () => expect(html.match(/<h3/g)?.length).toBe(1));
  it('a hidden pull quote renders nothing', () => expect(html.match(/italic leading-relaxed/g)?.length ?? 0).toBe(1));
  it('a hidden explanation falls back to the finding text', () => expect(html).toContain('First finding text.'));
});
