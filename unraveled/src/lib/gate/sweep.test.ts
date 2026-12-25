/**
 * Permanent check (24 Dec): when a claim is removed, every other place a reader
 * or listener could meet it is searched: report fields, subtitle, map and
 * timeline entries, audio script, share description, unposted social copy.
 */
import { describe, expect, it } from 'vitest';
import { removedBy, sweepRemoved, danglingReferences } from './sweep';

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

describe('a removed sentence takes the sentence that points back at it (25 Dec)', () => {
  it('flags "That combination…" left after the sentence it referred to was removed (MKUltra case against)', () => {
    const before = "Destroyed files are not a blank check. What the skeptic cannot explain away is Cameron's dual role. That combination is not a minor anomaly. The Belmont Report followed.";
    const removed = "What the skeptic cannot explain away is Cameron's dual role.";
    expect(danglingReferences(before, removed, before.replace(removed, ''))).toEqual(['That combination is not a minor anomaly.']);
  });
  it('passes when the next sentence stands on its own, or was removed too', () => {
    const before = 'First point. Second point. The Belmont Report followed.';
    expect(danglingReferences(before, 'Second point.', 'First point. The Belmont Report followed.')).toEqual([]);
    const b2 = 'A. Cameron had a dual role. That combination mattered. B follows.';
    expect(danglingReferences(b2, 'Cameron had a dual role.', 'A. B follows.')).toEqual([]);
  });
});
