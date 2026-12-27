/**
 * Stored checker answers, keyed by the exact question (model, instructions and
 * text). An unchanged question is never paid for twice; any change to a prompt,
 * the model or a source passage is a new question and is asked again.
 *
 * Live mode asks on a miss. Batch mode queues the miss for the half-price Batch
 * API (see batch.ts) and fails that check for now, so the gate stays closed
 * until every answer is in.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkerRequest, OUT_OF_CREDITS_MESSAGE, type AskModel } from './checker';

export interface PendingRequest { custom_id: string; body: Record<string, unknown> }
interface Stored { text?: string; error?: string; at: string }

/** Failures that are the model's answer (worth keeping); anything else is asked again next time. */
export const KEEP_FAILURE = /cut off|empty reply/;

export function storeAnswer(dir: string, id: string, a: { text?: string; error?: string }): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.json`), JSON.stringify({ ...a, at: new Date().toISOString() } satisfies Stored));
}

export function answerStore(dir: string, model: string, opts: { live?: AskModel } = {}) {
  const attempts = new Map<string, number>();
  const pending: PendingRequest[] = [];
  const store = {
    pending,
    reused: 0,
    ask: (async (system, user) => {
      const key = createHash('sha256').update(JSON.stringify([model, system, user])).digest('hex').slice(0, 32);
      // The same question asked again in one run (a retry) is a separate attempt with its own answer.
      const n = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, n);
      const id = `${key}.${n}`;
      const file = join(dir, `${id}.json`);
      if (existsSync(file)) {
        store.reused++;
        const a = JSON.parse(readFileSync(file, 'utf8')) as Stored;
        if (a.error != null) throw new Error(a.error);
        return a.text ?? '';
      }
      if (opts.live) {
        try {
          const text = await opts.live(system, user);
          storeAnswer(dir, id, { text });
          return text;
        } catch (e) {
          const msg = (e as Error).message;
          if (KEEP_FAILURE.test(msg) && msg !== OUT_OF_CREDITS_MESSAGE) storeAnswer(dir, id, { error: msg });
          throw e;
        }
      }
      if (!pending.some((p) => p.custom_id === id)) pending.push({ custom_id: id, body: { ...checkerRequest(system, user), model } });
      throw new Error('waiting for the batch answer (queued for the next batch)');
    }) as AskModel,
  };
  return store;
}

/**
 * Answers reused within one release only (Mike, 27 Dec). A rerun of the same release reuses an
 * answer only for an identical question: same text, source passages, model and instructions. The
 * first run's two fresh checks of changed text are attempts 1 and 2 of the same question, and both
 * carry over, so a problem either one flagged stays flagged until the text changes. An answer that
 * would leave anything "could not run" or "not checked" is never reused: one that is unsure, that
 * leaves out an item it was asked about, or whose check did not finish. Errors are never stored.
 */
export function reusableAnswer(user: string, text: string): boolean {
  if (/unsure/i.test(text)) return false;
  let reply: { status?: unknown };
  try { reply = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? ''); } catch { return false; }
  if ('status' in reply && reply.status !== 'checked') return false;
  const ids = [...user.matchAll(/^--- claim (\S+):|^=== (?:item )?(\S+?)(?: \(|:?$)/gm)].map((m) => m[1] ?? m[2]);
  return ids.every((id) => text.includes(`"${id}"`));
}

export function releaseStore(dir: string, release: string, model: string, live: AskModel) {
  const base = join(dir, release.replace(/[^\w.-]+/g, '_'));
  const attempts = new Map<string, number>();
  const store = {
    reused: 0, asked: 0,
    ask: (async (system, user) => {
      const key = createHash('sha256').update(JSON.stringify([model, system, user])).digest('hex').slice(0, 32);
      const n = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, n);
      const file = join(base, `${key}.${n}.json`);
      if (existsSync(file)) {
        const a = JSON.parse(readFileSync(file, 'utf8')) as Stored;
        if (a.text != null && reusableAnswer(user, a.text)) { store.reused++; return a.text; }
      }
      store.asked++;
      const text = await live(system, user);
      if (reusableAnswer(user, text)) storeAnswer(base, `${key}.${n}`, { text });
      return text;
    }) as AskModel,
  };
  return store;
}
