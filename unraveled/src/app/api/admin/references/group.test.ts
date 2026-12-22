import { describe, it, expect } from 'vitest';
import { groupReferences, referenceKey } from './group';
const row = {
  id: '1',
  session_id: 'a',
  citation_type: 'book',
  citation_raw: "Göbekli Tepe: The World's First Temple?",
};
describe('reference review', () => {
  it('groups variants while retaining each claim and each investigation', () => {
    const groups = groupReferences([
      row,
      { ...row, id: '2', session_id: 'b', citation_raw: 'Gobekli Tepe — The World’s First Temple' },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      ids: ['1', '2'],
      sessions: ['a', 'b'],
      candidate: { label: 'Check source type' },
    });
    expect(groups[0].forms).toHaveLength(2);
  });
  it('preserves URL case and distinguishes editions and source types', () => {
    expect(referenceKey('url', 'https://example.org/A')).not.toBe(
      referenceKey('url', 'https://example.org/a'),
    );
    expect(referenceKey('book', 'Astronomy 2')).not.toBe(referenceKey('book', 'Astronomy 3'));
    expect(referenceKey('doi', 'abc')).not.toBe(referenceKey('book', 'abc'));
  });
  it('does not combine absent references', () => {
    expect(
      groupReferences([
        row,
        { ...row, id: '2', citation_raw: null },
        { ...row, id: '3', citation_raw: null },
      ]),
    ).toHaveLength(3);
  });
});
