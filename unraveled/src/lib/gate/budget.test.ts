import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { budget, SPEND_LIMIT } from './budget';

const u = (inp: number, out: number) => ({ input_tokens: inp, output_tokens: out, output_tokens_details: { reasoning_tokens: out - 100 } });

describe('hard spending limits (Mike, 27 Dec): $3 a run, $15 a day', () => {
  it('books the actual cost of each call from its token counts', () => {
    const b = budget(mkdtempSync(join(tmpdir(), 'spend-')));
    const h = b.reserve(8000);
    b.settle(h, u(2000, 1000));
    expect(b.run.usd).toBeCloseTo(0.002 + 0.005);
    expect(b.day().calls).toBe(1);
  });
  it('refuses the call that would take a run over $3, before it is made', () => {
    const b = budget(mkdtempSync(join(tmpdir(), 'spend-')));
    b.settle(b.reserve(100), u(1_000_000, 397_000)); // $2.985
    expect(() => b.reserve(4000)).toThrow(SPEND_LIMIT);
  });
  it('counts calls still in flight, so parallel calls cannot overshoot together', () => {
    const b = budget(mkdtempSync(join(tmpdir(), 'spend-')), { run: 0.05, day: 15 });
    b.reserve(4000); b.reserve(4000);                     // 2 × ~$0.021 held
    expect(() => b.reserve(4000)).toThrow(SPEND_LIMIT);
  });
  it('the day limit holds across runs (a new budget reads the same day file)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spend-'));
    const first = budget(dir, { run: 100, day: 15 });
    for (let i = 0; i < 5; i++) first.settle(first.reserve(100), u(1_000_000, 380_000)); // 5 × $2.90 = $14.50
    const second = budget(dir);
    expect(second.run.usd).toBe(0);
    expect(() => second.reserve(4_000_000)).toThrow(/daily limit/);
  });
  it('a failed call releases its reservation and books nothing', () => {
    const b = budget(mkdtempSync(join(tmpdir(), 'spend-')), { run: 0.03, day: 15 });
    const h = b.reserve(4000);
    b.settle(h);
    expect(b.run.usd).toBe(0);
    expect(() => b.reserve(4000)).not.toThrow();
  });
});
