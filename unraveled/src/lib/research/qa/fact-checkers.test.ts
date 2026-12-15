import { describe, it, expect } from 'vitest';
import { FACT_CHECK_PANEL, FACT_CHECK_QUORUM, panelQuorumFailure } from './fact-checkers';

describe('fact-check panel', () => {
  it('has distinct checkers across multiple families, enough to survive one outage', () => {
    const ids = FACT_CHECK_PANEL.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length); // ids unique
    expect(new Set(FACT_CHECK_PANEL.map((c) => c.family)).size).toBeGreaterThanOrEqual(FACT_CHECK_QUORUM);
    expect(FACT_CHECK_PANEL.length).toBeGreaterThan(FACT_CHECK_QUORUM); // room for a provider to be down
  });
});

describe('panelQuorumFailure (one dead provider must not block QA)', () => {
  const total = 4;

  it('passes when quorum of checkers reported, even with a provider down', () => {
    const ok = new Set(['openai', 'grok', 'claude']);
    const errs = new Map([['perplexity', '401 out of credits']]);
    expect(panelQuorumFailure(ok, errs, total)).toBeNull(); // Perplexity down, QA still proceeds
  });

  it('passes at exactly the quorum', () => {
    expect(panelQuorumFailure(new Set(['openai', 'claude']), new Map([['perplexity', 'x'], ['grok', 'y']]), total)).toBeNull();
  });

  it('fails closed when fewer than quorum reported, naming the down providers', () => {
    const ok = new Set(['claude']);
    const errs = new Map([['perplexity', '401'], ['openai', '500'], ['grok', 'timeout']]);
    const msg = panelQuorumFailure(ok, errs, total);
    expect(msg).not.toBeNull();
    expect(msg).toContain('only 1 of 4');
    expect(msg).toContain('perplexity: 401');
  });

  it('fails closed when every checker is down', () => {
    expect(panelQuorumFailure(new Set(), new Map([['perplexity', 'x']]), total)).not.toBeNull();
  });
});
