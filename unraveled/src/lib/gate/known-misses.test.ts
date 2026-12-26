import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPairs, checkRemovedClaims, checkVersions } from './checker';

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

describe('a contradiction the checker found must not be dropped (found 26 Dec in the live checker test)', () => {
  // The checker's real reply (gpt-6.1-terra, 26 Dec): it names the short piece by its label ("Intro"), not its id.
  const reply = '{"status":"checked","conflicts":[{"id":"Intro","short_quote":"Two independent laboratories dated the cloth to the Middle Ages.","full_quote":"three independent laboratories, at Oxford, the University of Arizona and the Swiss Federal Institute of Technology","reason":"The short version says two laboratories, while the full report says three."}]}';
  it('keeps it when the checker names the piece by its label', async () => {
    const r = await checkVersions(async () => reply, [{ id: 'short', label: 'Intro', text: 'Two independent laboratories dated the cloth to the Middle Ages.' }],
      'In 1988 samples from one corner of the shroud were tested by three independent laboratories, at Oxford, the University of Arizona and the Swiss Federal Institute of Technology. They dated the linen to between 1260 and 1390.');
    expect(r.conflicts.map((c) => [c.id, c.verified])).toEqual([['short', true]]);
  });
});

describe('answers named by label still count; a missing answer is never a pass', () => {
  const items = [{ id: 'advocate_case', label: 'Case for', text: 'Across most of the region south of the Sahara, flood tales are rare.' }];
  it('matches a removed-claim answer that names the text by its label', async () => {
    const reply = JSON.stringify({ items: [{ id: 'Case for', restates: [{ quote: 'south of the Sahara, flood tales are rare', removed: '1' }] }] });
    expect((await checkRemovedClaims(async () => reply, ['Sub-Saharan Africa largely lacks flood myths.'], items)).map((h) => h.id)).toEqual(['advocate_case']);
  });
  it('treats a text the checker never answered for as not checked', async () => {
    await expect(checkRemovedClaims(async () => '{"items":[]}', ['Sub-Saharan Africa largely lacks flood myths.'], items)).rejects.toThrow(/did not answer/);
  });
});
