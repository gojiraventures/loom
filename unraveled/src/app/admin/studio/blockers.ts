type Step = {
  id?: string;
  status: string;
  job_type: string;
  run_after_job_ids?: string[] | null;
  last_error?: string | null;
  agent_id?: string | null;
  section_key?: string | null;
  reviewer_agent_id?: string | null;
  param_agent?: string;
  param_section?: string;
  param_reviewer?: string;
  params?: Record<string, unknown> | null;
};
export function assignment(j: Step) {
  return [
    j.agent_id || j.param_agent || j.params?.agent_id,
    j.section_key || j.param_section || j.params?.section_key,
    j.reviewer_agent_id || j.param_reviewer || j.params?.reviewer_agent_id,
  ];
}
export function blockers(jobs: Step[]) {
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const failures = new Set<Step>(),
    approvals = new Set<Step>();
  let affected = 0;
  const active = jobs.filter((j) => ['pending', 'queued', 'running'].includes(j.status));
  const overlap =
    active.length - new Set(active.map((j) => JSON.stringify([j.job_type, ...assignment(j)]))).size;
  for (const job of active) {
    if (job.status === 'running') continue;
    const todo = [...(job.run_after_job_ids ?? [])],
      seen = new Set<string>();
    let blocked = false;
    while (todo.length) {
      const id = todo.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const parent = byId.get(id);
      if (!parent) continue;
      if (parent.status === 'failed') {
        failures.add(parent);
        blocked = true;
      } else if (parent.status === 'awaiting_approval') {
        approvals.add(parent);
        blocked = true;
      } else if (['pending', 'queued'].includes(parent.status))
        todo.push(...(parent.run_after_job_ids ?? []));
    }
    if (blocked) affected++;
  }
  const quota = [...failures].filter((j) => /perplexity.*quota/i.test(j.last_error ?? '')).length;
  const summary = affected
    ? [
        affected + ' waiting',
        failures.size && failures.size + ' failed prerequisites',
        quota && 'Perplexity quota exceeded on ' + quota + ' calls',
        approvals.size && approvals.size + ' required approval' + (approvals.size === 1 ? '' : 's'),
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  return { affected, overlap, summary, failures: failures.size, approvals: approvals.size };
}
