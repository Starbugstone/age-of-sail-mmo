/**
 * Explicit-state breadth-first explorer. `next(state)` returns `{label, state, violations}`
 * steps; states are plain JSON values and are identified by their JSON text. Breadth-first
 * order makes the first trace recorded for an invariant a shortest one.
 */
export function explore({ initial, next, maxStates = 2_000_000 }) {
  const rootKey = JSON.stringify(initial);
  const parents = new Map([[rootKey, null]]);
  const violations = new Map();
  let frontier = [[rootKey, initial]];
  let depth = 0;
  let transitions = 0;
  let truncated = false;

  const traceTo = (key, lastLabel) => {
    const labels = [lastLabel];
    for (let at = parents.get(key); at !== null; at = parents.get(at.from)) labels.push(at.label);
    return labels.reverse();
  };

  while (frontier.length > 0 && !truncated) {
    const following = [];
    for (const [key, state] of frontier) {
      for (const step of next(state)) {
        transitions += 1;
        for (const name of step.violations) {
          if (!violations.has(name)) violations.set(name, traceTo(key, step.label));
        }
        const stepKey = JSON.stringify(step.state);
        if (parents.has(stepKey)) continue;
        if (parents.size >= maxStates) {
          truncated = true;
          break;
        }
        parents.set(stepKey, { from: key, label: step.label });
        following.push([stepKey, step.state]);
      }
      if (truncated) break;
    }
    frontier = following;
    if (frontier.length > 0) depth += 1;
  }
  return { states: parents.size, transitions, depth, truncated, violations };
}

export function formatTrace(labels) {
  return labels.map((label, index) => `${String(index + 1).padStart(2)}. ${label}`).join('\n');
}
