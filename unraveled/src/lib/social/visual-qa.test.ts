import { expect, it } from 'vitest';
import { parseVisualQa, visualQa } from './visual-qa';

it('parses a pass verdict', () => {
  expect(parseVisualQa('{"pass": true, "reasons": []}')).toEqual({ pass: true, reasons: [] });
});

it('parses a fail verdict with reasons', () => {
  const r = parseVisualQa('{"pass": false, "reasons": ["wrong subject", "added a fake date"]}');
  expect(r.pass).toBe(false);
  expect(r.reasons).toEqual(['wrong subject', 'added a fake date']);
});

it('strips code fences', () => {
  expect(parseVisualQa('```json\n{"pass": true, "reasons": []}\n```').pass).toBe(true);
});

it('fails closed on unparseable output', () => {
  const r = parseVisualQa('the model rambled and returned no json');
  expect(r.pass).toBe(false);
  expect(r.reasons.length).toBeGreaterThan(0);
});

it('a fail with no reasons still carries a reason', () => {
  const r = parseVisualQa('{"pass": false}');
  expect(r.pass).toBe(false);
  expect(r.reasons.length).toBeGreaterThan(0);
});

it('treats a missing/!==true pass as fail', () => {
  expect(parseVisualQa('{"reasons": []}').pass).toBe(false);
  expect(parseVisualQa('{"pass": "yes"}').pass).toBe(false);
});

it('fails closed (never passes) when NO provider is configured', async () => {
  const saved = { g: process.env.GOOGLE_AI_API_KEY, a: process.env.ANTHROPIC_API_KEY };
  delete process.env.GOOGLE_AI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    const r = await visualQa({
      copy: 'x', on_screen_text: 'x', content_type: 'quote_card', article_title: 't',
      rendered: { base64: 'AAAA', mime: 'image/png' },
    });
    expect(r.pass).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/unavailable/i);
  } finally {
    if (saved.g !== undefined) process.env.GOOGLE_AI_API_KEY = saved.g;
    if (saved.a !== undefined) process.env.ANTHROPIC_API_KEY = saved.a;
  }
});
