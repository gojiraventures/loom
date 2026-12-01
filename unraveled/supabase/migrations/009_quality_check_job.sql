-- Cloud QA loop: each check-and-fix round runs as its own job (Vercel's 300s
-- function limit is shorter than a full loop), chaining the next round.
alter table research_jobs drop constraint if exists research_jobs_job_type_check;
alter table research_jobs add constraint research_jobs_job_type_check check (job_type in (
  'agent_signal',
  'agent_evaluation',
  'cross_validation',
  'convergence_analysis',
  'adversarial_debate',
  'synthesis_outline',
  'synthesis_section',
  'synthesis_assembly',
  'editor_pass',
  'quality_check'
));
