import { handleAgentSignal } from './handlers/agent-signal';
import { handleAgentEvaluation } from './handlers/agent-evaluation';
import { handleCrossValidation } from './handlers/cross-validation';
import { handleConvergence } from './handlers/convergence';
import { handleDebate } from './handlers/debate';
import { handleSynthesisOutline } from './handlers/synthesis-outline';
import { handleSynthesisSection } from './handlers/synthesis-section';
import { handleSynthesisAssembly } from './handlers/synthesis-assembly';
import { handleEditorPass } from './handlers/editor-pass';
import { handleQualityCheck } from './handlers/quality-check';
import type { ResearchJob, JobType } from '@/lib/research/storage/jobs';

type Handler = (job: ResearchJob) => Promise<Record<string, unknown>>;

const HANDLERS: Record<JobType, Handler> = {
  agent_signal: handleAgentSignal,
  agent_evaluation: handleAgentEvaluation,
  cross_validation: handleCrossValidation,
  convergence_analysis: handleConvergence,
  adversarial_debate: handleDebate,
  synthesis_outline: handleSynthesisOutline,
  synthesis_section: handleSynthesisSection,
  synthesis_assembly: handleSynthesisAssembly,
  editor_pass: handleEditorPass,
  quality_check: handleQualityCheck,
};

export async function dispatch(job: ResearchJob): Promise<Record<string, unknown>> {
  const handler = HANDLERS[job.job_type];
  if (!handler) {
    throw new Error(`Unknown job_type: ${job.job_type}`);
  }
  return handler(job);
}
