import { describe, expect, it } from 'vitest';
import { showsHealthNote } from './health-sensitivity';

// R29 A4: the health note must not go missing silently. The stored flag was set only when a report was first
// assembled (from its title, subtitle and summary), and never on reports built before 23 Dec.
describe('health note on a report page', () => {
  it('shows when the stored flag is set', () => {
    expect(showsHealthNote({ health_sensitive: true })).toBe(true);
  });
  it('shows when the report text is about health even though the flag was never set', () => {
    expect(showsHealthNote({ executive_summary: 'Shamans drink the ayahuasca brew, which contains DMT.' })).toBe(true);
    expect(showsHealthNote({ jaw_drop_layers: [{ title: 'x', content: 'A clinical trial of psilocybin.' }] })).toBe(true);
  });
  it('does not show for a health word that appears only in a source title', () => {
    expect(showsHealthNote({ executive_summary: 'Temples that ring.', sources: [{ title: 'x', page_or_section: 'Alternative Therapies in Health and Medicine 14(5)' }] })).toBe(false);
    expect(showsHealthNote({ executive_summary: 'Temples that ring.', additional_sources: [{ title: 'Phototherapy notes' }] })).toBe(false);
  });
  it('R30: one passing health word is not a health page; a substance on the safety list, or two health words, is', () => {
    expect(showsHealthNote({ executive_summary: 'He had expertise in Van de Graaff generators and radiation therapy equipment.' })).toBe(false);
    expect(showsHealthNote({ executive_summary: 'Shamans use plant medicines like ayahuasca.' })).toBe(true); // one mention, but on the safety list
    expect(showsHealthNote({ executive_summary: 'A clinical trial tested the therapy.' })).toBe(true);
  });
  it('does not show for a report with no health content', () => {
    expect(showsHealthNote({ executive_summary: 'The pyramids were built by paid workers.' })).toBe(false);
  });
});
