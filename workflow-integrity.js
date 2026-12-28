// Called after topological sorting. Step numbers are 1-based in the stored diagram.
// Report a problem rather than redirecting an edge or inventing a business outcome.
export function workflowIssue(diagram) {
  const { steps, edges } = diagram;
  const outgoing = steps.map(() => []);
  const incoming = steps.map(() => 0);
  for (const edge of edges) {
    if (!Number.isInteger(edge?.from) || !Number.isInteger(edge.to) ||
        edge.from < 1 || edge.to <= edge.from || edge.to > steps.length)
      return 'A connection would leave the workflow or create a loop.';
    outgoing[edge.from - 1].push(edge);
    incoming[edge.to - 1]++;
  }
  if (incoming.slice(1).includes(0)) return 'Every step must be reachable from the start.';

  const key = value => value.trim().toLowerCase().replace(/\s+/g, ' ');
  const negative = /^(?:no\b|false\b|invalid\b|unavailable\b|declined\b|rejected\b|failed\b|not\b|insufficient\b|ineligible\b)/i;
  const success = /\b(?:success(?:ful(?:ly)?)?|confirmed|confirmation|confirm|approved|accepted|completed|issued|granted)\b/i;
  const failure = /\b(?:not|no|unsuccessful|failed|declined|denied|rejected|invalid|unavailable|unable|cannot|without|cancelled|refused)\b/i;
  const terminals = steps.map(() => new Set());
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i], paths = outgoing[i], name = 'Step ' + (i + 1);
    if (step.kind === 'outcome' && paths.length) return name + ' is an outcome but has outgoing connections.';
    if (!paths.length) {
      if (step.kind !== 'outcome') return name + ' needs an explicit outcome.';
      terminals[i].add(i);
      continue;
    }
    for (const edge of paths) {
      for (const end of terminals[edge.to - 1]) terminals[i].add(end);
    }
    if (step.kind !== 'decision' && paths.length === 1 && !step.label.trim().endsWith('?')) continue;
    const labels = paths.map(edge => key(edge.label));
    if (paths.length < 2 || labels.includes('') || new Set(labels).size !== paths.length ||
        new Set(paths.map(edge => edge.to)).size !== paths.length)
      return name + ' needs at least two distinctly labelled branches to different steps.';

    for (const edge of paths) {
      const target = steps[edge.to - 1];
      if (target.kind === 'outcome' && incoming[edge.to - 1] > 1)
        return name + ' skips directly to a shared outcome. Give each exception its own result or explicit recovery.';
      if (!negative.test(edge.label.trim())) continue;
      // A failed check must not unconditionally lead to the same completion as a pass.
      // A later explicit decision can model a recovery with a separate failure path.
      const ends = terminals[edge.to - 1];
      if (ends.size === 1) {
        const [end] = ends;
        const label = steps[end].label;
        if (success.test(label) && !failure.test(label))
          return name + ' sends “' + edge.label + '” to “' + label + '” without a separate failure outcome.';
      }
    }
  }
  return '';
}
