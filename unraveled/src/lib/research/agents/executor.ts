import { route } from '../llm/router';
import { parseJsonResponse } from '../llm/parse';
import { AgentFindingsSchema, AgentFindingSchema } from '../schemas';
import { buildAgentPrompt } from '../prompt-builder';
import { insertFindings } from '../storage/findings';
import { gateFindingCitations, enqueueBlockedCitations, parseCitation } from '../integrity/citation-gate';
import type { CitationResult, GateResult } from '../integrity/citation-gate';
import type { AgentDefinition, AgentFinding } from '../types';

export interface ExecuteAgentOptions {
  sessionId: string;
  additionalContext?: string;
  dryRun?: boolean; // Skip storage, just return findings
}

export interface AgentExecutionResult {
  agentId: string;
  findings: AgentFinding[];
  findingIds: string[];
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  error?: string;
}

/** Injectable deps so the gate decision can be unit-tested without the network. */
export interface GateFindingDeps {
  gate?: (sources: AgentFinding['sources']) => Promise<GateResult>;
  enqueue?: (sessionId: string, agentId: string, claimText: string, results: CitationResult[]) => Promise<void>;
}

/**
 * Runs the citation gate for a single finding and decides whether it may enter
 * the pipeline. Fail-CLOSED: if the gate itself errors (provider outage, timeout,
 * bug) the finding is held for human review as `check_unavailable`, never passed.
 *
 * @returns true if the finding passed the gate and may continue.
 */
export async function gateFinding(
  sessionId: string,
  agentId: string,
  finding: AgentFinding,
  deps: GateFindingDeps = {},
): Promise<boolean> {
  const gateFn = deps.gate ?? gateFindingCitations;
  const enqueueFn = deps.enqueue ?? enqueueBlockedCitations;

  let gate: GateResult;
  try {
    gate = await gateFn(finding.sources);
  } catch (err) {
    // The check did not run, so we cannot call the finding resolved.
    const msg = err instanceof Error ? err.message : String(err);
    const unchecked = finding.sources
      .filter((s) => s.credibility_tier <= 2)
      .map((s): CitationResult => ({
        citation: parseCitation(s),
        status: 'check_unavailable',
        error: `Citation gate error: ${msg}`,
      }));
    if (unchecked.length === 0) {
      // No tier-1/2 sources were ever gate-able, so the error is unrelated;
      // let the finding through as it would have been anyway.
      return true;
    }
    await enqueueFn(sessionId, agentId, finding.claim_text, unchecked);
    console.error(`[executor] ${agentId}: citation gate error — holding finding for review (${unchecked.length} unchecked source(s)): ${msg}`);
    return false;
  }

  if (gate.mustBlock) {
    const blocked = gate.results.filter((r) => r.status === 'unresolvable');
    await enqueueFn(sessionId, agentId, finding.claim_text, blocked);
    console.warn(`[executor] ${agentId}: citation-blocked finding — ${blocked.length} unresolvable source(s)`);
    return false;
  }

  return true;
}

export async function executeAgent(
  def: AgentDefinition,
  topic: string,
  researchQuestions: string[],
  options: ExecuteAgentOptions,
): Promise<AgentExecutionResult> {
  const { systemPrompt, userPrompt } = buildAgentPrompt(
    def,
    topic,
    researchQuestions,
    options.additionalContext,
  );

  let llmResponse;
  try {
    llmResponse = await route(
      {
        provider: def.llm.provider,
        systemPrompt,
        userPrompt,
        jsonMode: true,
        maxTokens: def.llm.maxTokens,
        temperature: def.llm.temperature,
        sessionId: options.sessionId,
      },
      def.id,
    );
  } catch (err) {
    return {
      agentId: def.id,
      findings: [],
      findingIds: [],
      inputTokens: 0,
      outputTokens: 0,
      durationMs: 0,
      error: `LLM call failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // Parse and validate via Zod
  let findings: AgentFinding[] = [];
  try {
    // parseJsonResponse handles: markdown fences, bare JSON, truncated/malformed output via jsonrepair
    const raw = parseJsonResponse(llmResponse);
    // Some LLMs return a bare array instead of { findings: [...] } — normalise it
    const normalized = Array.isArray(raw) ? { findings: raw } : raw;
    const result = AgentFindingsSchema.safeParse(normalized);
    if (result.success) {
      findings = result.data.findings.map((f) => ({
        ...f,
        agent_id: def.id,
      }));
    } else {
      // Full parse failed — try salvaging individual findings (handles truncated last item)
      const rawFindings = Array.isArray(normalized)
        ? normalized
        : (normalized as Record<string, unknown>).findings;
      if (!Array.isArray(rawFindings) || rawFindings.length === 0) {
        throw result.error;
      }
      const valid = rawFindings
        .map((f) => AgentFindingSchema.safeParse(f))
        .filter((r) => r.success)
        .map((r) => ({ ...(r as { success: true; data: AgentFinding }).data, agent_id: def.id }));
      if (valid.length === 0) throw result.error;
      console.warn(`[executor] ${def.id}: salvaged ${valid.length}/${rawFindings.length} findings after truncation`);
      findings = valid;
    }
  } catch (err) {
    return {
      agentId: def.id,
      findings: [],
      findingIds: [],
      inputTokens: llmResponse.inputTokens,
      outputTokens: llmResponse.outputTokens,
      durationMs: llmResponse.durationMs,
      error: `Schema validation failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // Citation gate: check tier 1 & 2 sources are resolvable before storing.
  // mustBlock findings are enqueued for human review and excluded from the pipeline.
  const passedFindings: AgentFinding[] = [];
  if (!options.dryRun) {
    for (const finding of findings) {
      if (await gateFinding(options.sessionId, def.id, finding)) {
        passedFindings.push(finding);
      }
    }
  } else {
    passedFindings.push(...findings);
  }

  let findingIds: string[] = [];
  if (!options.dryRun && passedFindings.length > 0) {
    try {
      findingIds = await insertFindings(options.sessionId, passedFindings, llmResponse.model, {
        input: llmResponse.inputTokens,
        output: llmResponse.outputTokens,
      });
    } catch (err) {
      console.error(`[executor] Failed to store findings for ${def.id}:`, err);
      // Non-fatal — return findings even if storage fails
    }
  }

  return {
    agentId: def.id,
    findings,
    findingIds,
    inputTokens: llmResponse.inputTokens,
    outputTokens: llmResponse.outputTokens,
    durationMs: llmResponse.durationMs,
  };
}
