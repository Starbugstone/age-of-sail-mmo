/** One preset's source: resolves the #ifdef forms the water shader uses. */
export function preset(source: string, defines: readonly string[]) {
  const stack: { active: boolean; taken: boolean }[] = [];
  const live = () => stack.every((frame) => frame.active);
  const out: string[] = [];
  for (const line of source.split('\n')) {
    const directive = /^\s*#(ifdef|ifndef|elif|else|endif)\b\s*(.*)$/.exec(line);
    if (!directive) {
      if (live()) out.push(line);
      continue;
    }
    const [, kind, rest] = directive;
    if (kind === 'ifdef' || kind === 'ifndef') {
      const active = defines.includes(rest!.trim()) === (kind === 'ifdef');
      stack.push({ active, taken: active });
    } else if (kind === 'endif') stack.pop();
    else {
      const frame = stack[stack.length - 1]!;
      const name = /^defined\((\w+)\)$/.exec(rest!.trim())?.[1];
      const active = !frame.taken && (kind === 'else' || defines.includes(name!));
      frame.active = active;
      frame.taken ||= active;
    }
  }
  return out.join('\n');
}
