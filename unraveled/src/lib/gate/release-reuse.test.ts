import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { releaseStore, reusableAnswer } from './answers';
import type { AskModel } from './checker';

const counting = (replies: string[]) => { let i = 0; const f: AskModel & { n: () => number } = Object.assign(async () => replies[Math.min(i++, replies.length - 1)], { n: () => i }); return f; };
const Q = '--- claim 1: The bridge opened in 1932.\nPASSAGES:\n(1) """..."""';
const OK = '{"identity":"match","claims":[{"id":"1","verdict":"supported","quotes":["opened in 1932"]}]}';
const FLAG = '{"identity":"match","claims":[{"id":"1","verdict":"contradicted","quotes":["opened in 1952"]}]}';

describe('answers reused within one release (Mike, 27 Dec)', () => {
  it('a rerun of the same release reuses both fresh answers to an identical question, in order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rel-'));
    const live = counting([OK, FLAG]);
    const first = releaseStore(dir, 'rome-1', 'm', live);
    expect([await first.ask('S', Q), await first.ask('S', Q)]).toEqual([OK, FLAG]); // checked twice
    const rerun = releaseStore(dir, 'rome-1', 'm', live);
    expect([await rerun.ask('S', Q), await rerun.ask('S', Q)]).toEqual([OK, FLAG]);  // the flag carries over
    expect(live.n()).toBe(2);
  });
  it('another release never reuses it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rel-'));
    const live = counting([OK]);
    await releaseStore(dir, 'rome-1', 'm', live).ask('S', Q);
    await releaseStore(dir, 'mkultra-1', 'm', live).ask('S', Q);
    expect(live.n()).toBe(2);
  });
  it('any change to the text, the passages, the instructions or the model is a new question', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rel-'));
    const live = counting([OK]);
    await releaseStore(dir, 'r', 'm', live).ask('S', Q);
    await releaseStore(dir, 'r', 'm', live).ask('S', Q.replace('1932', '1933'));
    await releaseStore(dir, 'r', 'm', live).ask('S2', Q);
    await releaseStore(dir, 'r', 'm2', live).ask('S', Q);
    expect(live.n()).toBe(4);
  });
  it('never reuses an answer that is unsure, leaves an item out, or did not finish; errors are not stored', async () => {
    expect(reusableAnswer(Q, '{"claims":[{"id":"1","verdict":"unsure"}]}')).toBe(false);
    expect(reusableAnswer('=== item a (heading)\nSHORT: x\n\n=== item b (heading)\nSHORT: y', '{"items":[{"id":"a","verdict":"matches"}]}')).toBe(false);
    expect(reusableAnswer('SHORT VERSIONS:\n--- x (Intro):\nt', '{"status":"partial","conflicts":[]}')).toBe(false);
    expect(reusableAnswer('=== key_findings.2\nSENTENCE: s', '{"items":[{"id":"key_findings.2","kind":"common"}]}')).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), 'rel-'));
    let n = 0;
    const flaky: AskModel = async () => { n++; if (n === 1) throw new Error('timeout'); return '{"claims":[{"id":"1","verdict":"unsure"}]}'; };
    await expect(releaseStore(dir, 'r', 'm', flaky).ask('S', Q)).rejects.toThrow('timeout');
    await releaseStore(dir, 'r', 'm', flaky).ask('S', Q);
    await releaseStore(dir, 'r', 'm', flaky).ask('S', Q);
    expect(n).toBe(3);
  });
});
