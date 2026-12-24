/**
 * Batch mode and answer reuse: the checker's answers are stored by exact
 * question, so an unchanged question is never paid for twice, and in batch
 * mode unanswered questions are queued for the half-price Batch API.
 */
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerStore } from './answers';
import { collectBatch, submitBatch } from './batch';
import { runGate } from './gate';
import type { AskModel } from './checker';
import type { ReportRow } from './types';

const dir = () => mkdtempSync(join(tmpdir(), 'gate-answers-'));

describe('answer store', () => {
  it('live: asks once, then reuses the stored answer for the same question', async () => {
    const d = dir();
    const live = vi.fn(async () => '{"ok":1}') as unknown as AskModel;
    const a = answerStore(d, 'gpt-x', { live });
    expect(await a.ask('sys', 'user')).toBe('{"ok":1}');
    const b = answerStore(d, 'gpt-x', { live });
    expect(await b.ask('sys', 'user')).toBe('{"ok":1}');
    expect(live).toHaveBeenCalledTimes(1);
    expect(b.reused).toBe(1);
  });

  it('a different model, prompt or question is a new question', async () => {
    const d = dir();
    const live = vi.fn(async () => '{}') as unknown as AskModel;
    await answerStore(d, 'gpt-x', { live }).ask('sys', 'user');
    await answerStore(d, 'gpt-y', { live }).ask('sys', 'user');
    await answerStore(d, 'gpt-x', { live }).ask('sys2', 'user');
    await answerStore(d, 'gpt-x', { live }).ask('sys', 'user2');
    expect(live).toHaveBeenCalledTimes(4);
  });

  it('asking the same question again in one run is a separate attempt (a retry gets a fresh answer)', async () => {
    const d = dir();
    let n = 0;
    const live = (async () => `{"n":${++n}}`) as AskModel;
    const a = answerStore(d, 'gpt-x', { live });
    expect(await a.ask('s', 'u')).toBe('{"n":1}');
    expect(await a.ask('s', 'u')).toBe('{"n":2}');
  });

  it('batch: an unanswered question is queued and the check fails closed for now', async () => {
    const a = answerStore(dir(), 'gpt-x');
    await expect(a.ask('s', 'u')).rejects.toThrow(/waiting for the batch/);
    expect(a.pending).toHaveLength(1);
    expect(a.pending[0].body).toMatchObject({ instructions: 's' });
  });

  it('a stored failure is replayed as the same plain failure', async () => {
    const d = dir();
    const live = (async () => { throw new Error('checker reply was cut off (max_output_tokens)'); }) as AskModel;
    await expect(answerStore(d, 'gpt-x', { live }).ask('s', 'u')).rejects.toThrow(/cut off/);
    await expect(answerStore(d, 'gpt-x').ask('s', 'u')).rejects.toThrow(/cut off/);
  });

  it('out of credits is never stored, so it is asked again once there are credits', async () => {
    const d = dir();
    const live = (async () => { throw new Error('the checker\'s OpenAI account is out of credits; nothing was checked'); }) as AskModel;
    await expect(answerStore(d, 'gpt-x', { live }).ask('s', 'u')).rejects.toThrow(/out of credits/);
    expect(readdirSync(d)).toEqual([]);
  });

  it('the gate runs in batch mode, queues every question, and blocks until answers arrive', async () => {
    const a = answerStore(dir(), 'gpt-x');
    const r: ReportRow = {
      id: '1', topic: 't', slug: 's', title: 'T', published: true,
      synthesized_output: {
        title: 'T', subtitle: '', executive_summary: 'It began in 1957.[1]', convergence_score: 0, key_findings: [], traditions_analyzed: [],
        advocate_case: '', skeptic_case: '', jaw_drop_layers: [{ level: 1, title: 'H', content: 'It began in 1957.[1]', evidence_hook: 'It began in 1957.' }],
        shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [], how_cultures_describe: {},
        sources: [{ title: 'Records', source_type: 'government_record', url: 'https://example.org/a', credibility_tier: 1 } as never],
      },
      quick_brief: null, driving_question: null, overview_summary: 'In 1957 it began.', overview_advocate_summary: null, overview_skeptic_summary: null,
      overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
    };
    const res = await runGate(r, { ask: a.ask, fetchSource: async (url) => ({ url, status: 200, verdict: 'ok', text: 'Records. It began in 1957. '.repeat(20), title: 'Records', via: 'direct' }) });
    expect(res.pass).toBe(false);
    expect(a.pending.length).toBeGreaterThan(0);
    // Each question is queued once: waiting is not an unreadable reply, so it is not retried (dry run found 2x).
    expect(a.pending.filter((p) => !p.custom_id.endsWith('.1'))).toEqual([]);
  });
});

describe('batch client', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('submits one JSONL file to the Responses batch endpoint with a 24h window', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const calls: { url: string; body: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: init.body });
      if (url.endsWith('/files')) return Response.json({ id: 'file-1' });
      return Response.json({ id: 'batch-1', status: 'validating' });
    }));
    const id = await submitBatch([{ custom_id: 'a.1', body: { model: 'm' } }, { custom_id: 'b.1', body: { model: 'm' } }]);
    expect(id).toBe('batch-1');
    const file = (calls[0].body as FormData).get('file') as File;
    const lines = (await file.text()).trim().split('\n').map((l) => JSON.parse(l));
    expect(lines).toEqual([
      { custom_id: 'a.1', method: 'POST', url: '/v1/responses', body: { model: 'm' } },
      { custom_id: 'b.1', method: 'POST', url: '/v1/responses', body: { model: 'm' } },
    ]);
    expect(JSON.parse(calls[1].body as string)).toEqual({ input_file_id: 'file-1', endpoint: '/v1/responses', completion_window: '24h' });
  });

  it('collects a finished batch: answers and cut-off replies are stored; server errors and out of credits are asked again next round', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const d = dir();
    const a = answerStore(d, 'gpt-x');
    await a.ask('s', 'good').catch(() => {});
    await a.ask('s', 'cut').catch(() => {});
    await a.ask('s', 'broke').catch(() => {});
    await a.ask('s', 'nocredit').catch(() => {});
    const [good, cut, broke, nocredit] = a.pending.map((p) => p.custom_id);
    const out = [
      { custom_id: good, response: { status_code: 200, body: { status: 'completed', output: [{ type: 'message', content: [{ text: '{"ok":true}' }] }], usage: { input_tokens: 10, output_tokens: 2 } } } },
      { custom_id: cut, response: { status_code: 200, body: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } } },
      { custom_id: broke, response: { status_code: 500, body: { error: { message: 'server error' } } } },
      { custom_id: nocredit, error: { code: 'insufficient_quota', message: 'quota' } },
    ].map((l) => JSON.stringify(l)).join('\n');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('/batches/') ? Response.json({ id: 'batch-1', status: 'completed', output_file_id: 'out-1' }) : new Response(out))));
    const res = await collectBatch('batch-1', d);
    expect(res).toMatchObject({ status: 'completed', stored: 2, not_stored: 2 });
    const b = answerStore(d, 'gpt-x');
    expect(await b.ask('s', 'good')).toBe('{"ok":true}');
    await expect(b.ask('s', 'cut')).rejects.toThrow(/cut off/);
    await expect(b.ask('s', 'broke')).rejects.toThrow(/waiting for the batch/);
    await expect(b.ask('s', 'nocredit')).rejects.toThrow(/waiting for the batch/);
  });

  it('an unfinished batch is reported, not collected', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ id: 'batch-1', status: 'in_progress', request_counts: { total: 10, completed: 4, failed: 0 } })));
    expect(await collectBatch('batch-1', dir())).toMatchObject({ status: 'in_progress', done: false, counts: { total: 10, completed: 4 } });
  });
});
