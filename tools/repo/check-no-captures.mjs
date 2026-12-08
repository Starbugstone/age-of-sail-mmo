#!/usr/bin/env node
// Fails when git tracks capture output. Maintainer rule (2026-12-08): no captures in git.
// Screenshots, sheets, crops, clips and frames stay in git-ignored frontend/lab-captures/.
// Committed images and video are limited to real art assets and concept art.
import { execFileSync } from 'node:child_process';

const media = /\.(png|jpe?g|gif|webp|avif|bmp|tiff?|mp4|webm|mov|mkv|apng)$/i;
const allowed = [
  /^docs\/concept-art\//,
  /^frontend\/apps\/[^/]+\/public\/assets\//,
  /^frontend\/packages\/[^/]+\/(art|assets)\//,
];
const forbiddenDir = /(^|\/)(lab-captures|test-results|playwright-report)\/|^docs\/provenance\/captures\//;
// Docs must not point at capture output either: it does not exist in a fresh clone.
const captureLink = /\]\([^)]*(lab-captures\/|provenance\/captures\/|\bcaptures\/)[^)]*\)/;

let root;
try {
  root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
} catch (error) {
  // The lab container has no git binary. CI and host runs still enforce the rule.
  if (error.code === 'ENOENT') {
    console.warn('check-no-captures: skipped, git is not installed here (CI enforces it)');
    process.exit(0);
  }
  throw error;
}
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter(Boolean);

const problems = [];
for (const file of files) {
  if (forbiddenDir.test(file)) problems.push(`${file}: capture output is tracked`);
  else if (media.test(file) && !allowed.some((re) => re.test(file)))
    problems.push(`${file}: image or video outside the art and concept-art folders`);
}

const { readFileSync } = await import('node:fs');
for (const file of files.filter((f) => f.endsWith('.md'))) {
  const lines = readFileSync(`${root}/${file}`, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (captureLink.test(line)) problems.push(`${file}:${i + 1}: links to a capture`);
  });
}

if (problems.length) {
  console.error('No captures in git. Keep them in git-ignored frontend/lab-captures/ and report them by path.');
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`check-no-captures: ${files.length} tracked files, no captures`);
