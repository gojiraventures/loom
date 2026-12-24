/**
 * Permanent check (24 Dec): when a claim is removed, every other place a reader
 * or listener could meet it is searched: report fields, subtitle, map and
 * timeline entries, audio script, share description, unposted social copy.
 */
import { describe, expect, it } from 'vitest';
import { removedBy, sweepRemoved } from './sweep';

const places = [
  { where: 'Research summary', text: 'Seven boxes of financial records survived.[12] The program ran from 1953 to 1964.' },
  { where: 'Audio script', text: 'Co-Host: Some of these features have been submerged for seven thousand years. It largely isn\'t.' },
  { where: 'Map: Gilgamesh Tablet XI', text: 'Utnapishtim survives. 12+ structural parallels with Genesis.' },
];

describe('removed-claim sweep', () => {
  it('finds a removed sentence still present elsewhere, ignoring citations and punctuation', () => {
    const hits = sweepRemoved(places, [{ removed: 'Seven boxes of financial records survived!' }]);
    expect(hits).toEqual([{ where: 'Research summary', match: 'Seven boxes of financial records survived.[12]' }]);
  });

  it('finds a declared claim pattern in the audio script and the map', () => {
    const hits = sweepRemoved(places, [{ removed: '', patterns: [/submerged for seven thousand years/i, /12\+ structural parallels/] }]);
    expect(hits.map((h) => h.where)).toEqual(['Audio script', 'Map: Gilgamesh Tablet XI']);
  });

  it('is clean when nothing remains', () => {
    expect(sweepRemoved(places, [{ removed: 'The empire was hidden.', patterns: [/Tartaria Magna/] }])).toEqual([]);
  });
  it('a citation-only change removes nothing; a dropped sentence is removed', () => {
    expect(removedBy('Woolley declared he had found the biblical Flood.[7][8]', 'Woolley declared he had found the biblical Flood.[8]')).toEqual([]);
    expect(removedBy('The boxes survived. They were misfiled in a records center.', 'The boxes survived.')).toEqual(['They were misfiled in a records center.']);
    expect(removedBy('What survived the destruction of the records? We follow the money.', 'New intro.')).toEqual(['We follow the money.']);
  });
});
