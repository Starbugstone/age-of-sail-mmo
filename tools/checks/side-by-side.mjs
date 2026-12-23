// Runs npm scripts of frontend/ side by side, at most four at a time, in the order given:
//   node ../tools/checks/side-by-side.mjs lint typecheck test
// Every script runs to its end. The output of each appears in one piece when it finishes, and the
// exit code is 1 if any of them failed.
import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";

const AT_ONCE = 4;
// Alone, Vitest starts a worker on every core but one. Here it leaves room for its neighbours, so the
// whole gate loads the machine no more than Vitest alone and long simulations keep clear of their timeouts.
const env = {
  VITEST_MAX_WORKERS: String(Math.max(2, availableParallelism() - AT_ONCE)),
  ...process.env,
};

const names = process.argv.slice(2);
if (!names.length) {
  console.error("Name the npm scripts to run.");
  process.exit(2);
}
const started = Date.now();
const since = (start) => `${((Date.now() - start) / 1000).toFixed(1)} s`;

const run = (name) =>
  new Promise((done) => {
    const start = Date.now();
    const output = [];
    const child = spawn("npm", ["run", "--silent", name], {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.on("data", (part) => output.push(part));
    child.stderr.on("data", (part) => output.push(part));
    child.on("error", (error) => output.push(Buffer.from(`${error}\n`)));
    child.on("close", (code, signal) => {
      const passed = code === 0;
      console.log(
        `\n=== ${name}: ${passed ? "passed" : `FAILED (${signal ?? `exit ${code}`})`} in ${since(start)}`,
      );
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
  `\n${results.length} checks in ${since(started)}. ${failed.length ? `FAILED: ${failed.join(", ")}` : "All passed."}`,
);
process.exitCode = failed.length ? 1 : 0;
