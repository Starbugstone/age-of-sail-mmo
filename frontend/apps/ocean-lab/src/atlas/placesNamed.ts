import { towns } from './directory';

// Longest first, so "Torre del Greco" is never also read as a shorter name inside it.
const byLength = [...towns].sort((a, b) => b.name.length - a.name.length);
const letter = /[\p{L}\p{N}]/u;

/** The ports named in lines the server wrote as plain sentences, in the order they are named. */
export function portsNamed(lines: readonly string[]) {
  const found: { id: string; at: number }[] = [];
  let offset = 0;
  for (let line of lines) {
    for (const { id, name } of byLength) {
      for (let at = line.indexOf(name); at >= 0; at = line.indexOf(name, at + 1)) {
        if (letter.test(line[at - 1] ?? '') || letter.test(line[at + name.length] ?? '')) continue;
        found.push({ id, at: offset + at });
        line = line.slice(0, at) + ' '.repeat(name.length) + line.slice(at + name.length);
      }
    }
    offset += line.length;
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.id))];
}
