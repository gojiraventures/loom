/**
 * Hard spending limits on the paid checker (Mike, 27 Dec): $3 a run, $15 a day. Every paid call
 * reserves its likely cost first and is refused if that would cross either limit; the actual cost is
 * then booked from the reply's token counts. The day's total lives in .gate/spend/<date>.json, so it
 * holds across scripts. A refused call is an error, so the check it belonged to "could not run":
 * never a pass. Prices are gpt-6.1-terra's: $1 per million input tokens, $5 per million output
 * tokens (hidden reasoning tokens are billed as output).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const PRICE = { input: 1 / 1e6, output: 5 / 1e6 };
export const LIMITS = { run: 3, day: 15 };
/** Reserved per call before the reply is known: its input plus 4,000 output tokens (typical is ~1,000). */
export const RESERVE_OUTPUT_TOKENS = 4000;
export const SPEND_LIMIT = 'spending limit reached';

export interface Ledger { date: string; usd: number; calls: number; input_tokens: number; output_tokens: number; reasoning_tokens: number }
const today = () => new Date().toLocaleDateString('en-CA');

export function budget(dir = join(process.cwd(), '.gate/spend'), limits = LIMITS) {
  const file = () => join(dir, `${today()}.json`);
  const readDay = (): Ledger => (existsSync(file()) ? JSON.parse(readFileSync(file(), 'utf8')) as Ledger : { date: today(), usd: 0, calls: 0, input_tokens: 0, output_tokens: 0, reasoning_tokens: 0 });
  const run = { usd: 0, calls: 0, input_tokens: 0, output_tokens: 0, reasoning_tokens: 0 };
  let reserved = 0;
  return {
    run,
    day: readDay,
    /** Before a call: reserve its likely cost, or refuse. Returns the amount to release afterwards. */
    reserve(inputChars: number): number {
      const est = (inputChars / 4) * PRICE.input + RESERVE_OUTPUT_TOKENS * PRICE.output;
      const day = readDay().usd;
      if (run.usd + reserved + est > limits.run) throw new Error(`${SPEND_LIMIT}: this run has spent $${run.usd.toFixed(2)} of its $${limits.run} limit; nothing more is checked`);
      if (day + reserved + est > limits.day) throw new Error(`${SPEND_LIMIT}: today's checker spend is $${day.toFixed(2)} of the $${limits.day} daily limit; nothing more is checked`);
      reserved += est;
      return est;
    },
    /** After a call: release the reservation and book what it actually cost. */
    settle(est: number, u?: { input_tokens?: number; output_tokens?: number; output_tokens_details?: { reasoning_tokens?: number } }) {
      reserved -= est;
      if (!u) return;
      const usd = (u.input_tokens ?? 0) * PRICE.input + (u.output_tokens ?? 0) * PRICE.output;
      for (const t of [run]) { t.usd += usd; t.calls++; t.input_tokens += u.input_tokens ?? 0; t.output_tokens += u.output_tokens ?? 0; t.reasoning_tokens += u.output_tokens_details?.reasoning_tokens ?? 0; }
      const d = readDay();
      d.usd += usd; d.calls++; d.input_tokens += u.input_tokens ?? 0; d.output_tokens += u.output_tokens ?? 0; d.reasoning_tokens += u.output_tokens_details?.reasoning_tokens ?? 0;
      mkdirSync(dir, { recursive: true });
      writeFileSync(file(), JSON.stringify(d, null, 1));
    },
    summary: () => `checker spend this run: $${run.usd.toFixed(2)} (${run.calls} calls, ${run.input_tokens.toLocaleString()} in, ${run.output_tokens.toLocaleString()} out of which ${run.reasoning_tokens.toLocaleString()} reasoning); today: $${readDay().usd.toFixed(2)} of $${limits.day}`,
  };
}

/** The one budget every paid call in this process goes through. */
export const spend = budget();
