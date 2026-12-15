import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { gateFinding, type GateFindingDeps } from './executor';
import type { GateResult } from '../integrity/citation-gate';
import type { AgentFinding, SourceReference } from '../types';

// A finding carries only what the gate reads (sources, claim_text); the rest is
// filler to satisfy the type.
function makeFinding(sources: SourceReference[], claim = 'a claim'): AgentFinding {
  return {
    agent_id: 'agent-1',
    claim_text: claim,
    claim_type: 'factual',
    evidence_type: 'documentary',
    strength: 'moderate',
    confidence: 0.5,
    sources,
    traditions: [],
    time_period: null,
    geographic_scope: [],
    contradicts: [],
    supports: [],
    open_questions: [],
    raw_excerpts: [],
  } as unknown as AgentFinding;
}

function source(tier: SourceReference['credibility_tier'], over: Partial<SourceReference> = {}): SourceReference {
  return {
    title: 'Some Source',
    source_type: 'journal',
    url: 'https://example.com/a',
    credibility_tier: tier,
    ...over,
  };
}

describe('gateFinding (fail-closed citation gate)', () => {
  let enqueue: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    enqueue = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('HOLDS the finding when the gate itself throws (does not fail open)', async () => {
    const deps: GateFindingDeps = {
      gate: vi.fn().mockRejectedValue(new Error('Crossref outage')),
      enqueue,
    };
    const finding = makeFinding([source(1), source(2)]);

    const passed = await gateFinding('sess', 'agent-1', finding, deps);

    expect(passed).toBe(false); // regression guard: must NOT be true on gate error
    expect(enqueue).toHaveBeenCalledTimes(1);
    const [, , , results] = enqueue.mock.calls[0];
    // Every held source is recorded as an honest "check_unavailable", not resolved.
    expect(results).toHaveLength(2);
    expect(results.every((r: { status: string }) => r.status === 'check_unavailable')).toBe(true);
    expect(results[0].error).toContain('Crossref outage');
  });

  it('only holds tier-1/2 sources when the gate throws', async () => {
    const deps: GateFindingDeps = {
      gate: vi.fn().mockRejectedValue(new Error('boom')),
      enqueue,
    };
    const finding = makeFinding([source(1), source(4), source(5)]);

    const passed = await gateFinding('sess', 'agent-1', finding, deps);

    expect(passed).toBe(false);
    const [, , , results] = enqueue.mock.calls[0];
    expect(results).toHaveLength(1); // only the tier-1 source is gate-able
  });

  it('PASSES a finding with no tier-1/2 sources even if the gate throws (nothing was checkable)', async () => {
    const deps: GateFindingDeps = {
      gate: vi.fn().mockRejectedValue(new Error('boom')),
      enqueue,
    };
    const finding = makeFinding([source(3), source(5)]);

    const passed = await gateFinding('sess', 'agent-1', finding, deps);

    expect(passed).toBe(true);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('blocks and enqueues when the gate reports an unresolvable source', async () => {
    const gateResult: GateResult = {
      pass: false,
      mustBlock: true,
      results: [
        { citation: { type: 'url', raw: 'x', normalized: 'x' }, status: 'unresolvable', error: '404' },
        { citation: { type: 'url', raw: 'y', normalized: 'y' }, status: 'resolved' },
      ],
    };
    const deps: GateFindingDeps = { gate: vi.fn().mockResolvedValue(gateResult), enqueue };

    const passed = await gateFinding('sess', 'agent-1', makeFinding([source(1), source(2)]), deps);

    expect(passed).toBe(false);
    const [, , , results] = enqueue.mock.calls[0];
    expect(results).toHaveLength(1); // only the unresolvable one is queued
    expect(results[0].status).toBe('unresolvable');
  });

  it('passes a clean finding without enqueueing anything', async () => {
    const gateResult: GateResult = { pass: true, mustBlock: false, results: [] };
    const deps: GateFindingDeps = { gate: vi.fn().mockResolvedValue(gateResult), enqueue };

    const passed = await gateFinding('sess', 'agent-1', makeFinding([source(1)]), deps);

    expect(passed).toBe(true);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
