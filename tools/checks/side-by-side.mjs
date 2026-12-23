// Runs npm scripts of frontend/ side by side, at most three at a time, in the order given:
//   node ../tools/checks/side-by-side.mjs lint typecheck format:check
// Vitest is not one of them: it already uses every core, and its long simulations reach their timeouts
// on a busy machine when lint and types run beside them.
// Every script runs to its end. The output of each appears in one piece when it finishes, and the
// exit code is 1 if any of them failed.
import { spawn } from 'node:child_process';

const AT_ONCE = 3;
const names = process.argv.slice(2);
if (!names.length) {
  console.error('Name the npm scripts to run.');
  process.exit(2);
}
const started = Date.now();
const since = (start) => `${((Date.now() - start) / 1000).toFixed(1)} s`;

const run = (name) =>
  new Promise((done) => {
    const start = Date.now();
    const output = [];
    const child = spawn('npm', ['run', '--silent', name], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (part) => output.push(part));
    child.stderr.on('data', (part) => output.push(part));
    child.on('error', (error) => output.push(Buffer.from(`${error}\n`)));
    child.on('close', (code, signal) => {
      const passed = code === 0;
      console.log(`\n=== ${name}: ${passed ? 'passed' : `FAILED (${signal ?? `exit ${code}`})`} in ${since(start)}`);
      process.stdout.write(Buffer.concat(output));
      done({ name, passed });
    });
  });

const waiting = [...names];
const results = [];
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    while (waiting.length) results.push(await run(waiting.shift()));
  }),
);

const failed = results.filter(({ passed }) => !passed).map(({ name }) => name);
console.log(
  `\n${results.length} checks in ${since(started)}. ${failed.length ? `FAILED: ${failed.join(', ')}` : 'All passed.'}`,
);
process.exitCode = failed.length ? 1 : 0;
