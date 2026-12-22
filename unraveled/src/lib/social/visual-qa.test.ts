import { expect, it } from 'vitest';
import { parseVisualQa } from './visual-qa';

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
