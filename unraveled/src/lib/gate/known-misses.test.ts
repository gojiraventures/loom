import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPairs, checkRemovedClaims } from './checker';

// Mike, 26 Dec: Dragon's Leviathan and Chinese pharmacy headings contradict their own text, and
// Rome's pull quotes say "confirmed" with nothing behind it. These are the independent checker's
// real answers on those items (recorded 26 Dec), replayed so the test needs no network.
const fx = JSON.parse(readFileSync('src/lib/gate/fixtures/pairs-known-misses.json', 'utf8')) as {
  items: { id: string; kind: 'heading' | 'pull quote'; short: string; body: string; where: string }[];
  answers: { system: string; user: string; reply: string }[];
};
const replay = async (system: string, user: string) => {
  const a = fx.answers.find((x) => x.system === system && x.user === user);
  if (!a) throw new Error('no recorded answer for this question');
  return a.reply;
};

describe('a heading or pull quote its own text does not support (Mike, 26 Dec)', () => {
  it.each([
    ['p1', 'Dragon: "Leviathan\'s Name Literally Means \'The Coiled One\'" (text: etymology uncertain)'],
    ['p2', 'Dragon: pull quote "a lightly modified Canaanite word meaning \'the coiled one\'"'],
    ['p3', 'Dragon: "Chinese Pharmacies Preserved Dinosaur Fossils" (text: Miocene and Pleistocene mammals)'],
    ['p4', 'Dragon: pull quote "preserving dinosaur fossils for centuries"'],
    ['p5', 'Rome: San Clemente pull quote "confirmed archaeological fact … confirmed"'],
  ])('%s %s is not passed', async (id) => {
    const res = await checkPairs(replay, fx.items);
    expect(res.find((r) => r.id === id)?.verdict).not.toBe('matches');
    expect(res.find((r) => r.id === id)?.verdict).not.toBe('unsure');
  });
});

describe('a claim removed as false, said again in new words (Mike, 26 Dec)', () => {
  const rx = JSON.parse(readFileSync('src/lib/gate/fixtures/removed-claims-reworded.json', 'utf8')) as {
    removed: string[]; items: { id: string; label: string; text: string }[]; answers: { system: string; user: string; reply: string }[];
  };
  const ask = async (system: string, user: string) => {
    const a = rx.answers.find((x) => x.system === system && x.user === user);
    if (!a) throw new Error('no recorded answer for this question');
    return a.reply;
  };
  it('catches the reworded Sub-Saharan claim and the Nunn card, and passes a sentence that reports the claim as disputed', async () => {
    const hits = await checkRemovedClaims(ask, rx.removed, rx.items);
    expect(hits.map((h) => [h.id, h.removed, h.verified])).toEqual([['t1', rx.removed[0], true], ['t3', rx.removed[1], true]]);
  });
});
