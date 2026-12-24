/**
 * OpenAI Batch API for the checker: the same model and the same requests at
 * about half the price, answered within 24 hours. Answers land in the answer
 * store (answers.ts), and the gate is run again to read them.
 */
import { OUT_OF_CREDITS, OUT_OF_CREDITS_MESSAGE, replyText, type ResponsesReply } from './checker';
import { KEEP_FAILURE, storeAnswer, type PendingRequest } from './answers';

const API = 'https://api.openai.com/v1';
const auth = () => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY is not set');
  return { Authorization: `Bearer ${key}` };
};

async function ok(res: Response, what: string): Promise<Response> {
  if (res.ok) return res;
  const body = (await res.text()).replace(/\s+/g, ' ');
  if (OUT_OF_CREDITS.test(body)) throw new Error(OUT_OF_CREDITS_MESSAGE);
  throw new Error(`${what} failed (HTTP ${res.status}): ${body.slice(0, 200)}`);
}

/** Uploads the requests as one JSONL file and starts a batch. Returns the batch id. */
export async function submitBatch(requests: PendingRequest[]): Promise<string> {
  const jsonl = requests.map((r) => JSON.stringify({ custom_id: r.custom_id, method: 'POST', url: '/v1/responses', body: r.body })).join('\n') + '\n';
  const form = new FormData();
  form.append('purpose', 'batch');
  form.append('file', new File([jsonl], 'gate-batch.jsonl', { type: 'application/jsonl' }));
  const file = await (await ok(await fetch(`${API}/files`, { method: 'POST', headers: auth(), body: form }), 'Uploading the batch file')).json() as { id: string };
  const batch = await (await ok(await fetch(`${API}/batches`, {
    method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ input_file_id: file.id, endpoint: '/v1/responses', completion_window: '24h' }),
  }), 'Starting the batch')).json() as { id: string };
  return batch.id;
}

interface Batch { id: string; status: string; output_file_id?: string | null; error_file_id?: string | null; request_counts?: { total: number; completed: number; failed: number } }
const FINISHED = new Set(['completed', 'failed', 'expired', 'cancelled']);

/**
 * Reads a batch. Unfinished: reports progress. Finished: stores every answer
 * (and every cut-off reply) in `dir`; server errors and out-of-credits are not
 * stored, so the next round asks them again.
 */
export async function collectBatch(id: string, dir: string): Promise<{ status: string; done: boolean; counts?: Batch['request_counts']; stored: number; not_stored: number }> {
  const b = await (await ok(await fetch(`${API}/batches/${id}`, { headers: auth() }), 'Reading the batch')).json() as Batch;
  if (!FINISHED.has(b.status)) return { status: b.status, done: false, counts: b.request_counts, stored: 0, not_stored: 0 };
  let stored = 0;
  let notStored = 0;
  for (const fileId of [b.output_file_id, b.error_file_id]) {
    if (!fileId) continue;
    const text = await (await ok(await fetch(`${API}/files/${fileId}/content`, { headers: auth() }), 'Downloading batch answers')).text();
    for (const line of text.split('\n').filter((l) => l.trim())) {
      const l = JSON.parse(line) as { custom_id: string; response?: { status_code: number; body: ResponsesReply }; error?: unknown };
      if (l.error || !l.response || l.response.status_code !== 200) { notStored++; continue; }
      try { storeAnswer(dir, l.custom_id, { text: replyText(l.response.body) }); stored++; } catch (e) {
        const msg = (e as Error).message;
        if (KEEP_FAILURE.test(msg)) { storeAnswer(dir, l.custom_id, { error: msg }); stored++; } else notStored++;
      }
    }
  }
  return { status: b.status, done: true, counts: b.request_counts, stored, not_stored: notStored };
}
