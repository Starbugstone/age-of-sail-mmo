/**
 * Fails when the game's start grows past its download budget: the files that index.html names, which
 * a browser fetches before the helm appears. Run it on a build:
 *
 *   node tools/repo/check-download.mjs frontend/apps/ocean-lab/dist
 *
 * Raise a budget only for something a player needs on the first screen. Anything else belongs behind
 * an import() (atlas/later.ts) or a later fetch. See docs/client.md#loading.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const budgetKB = { scripts: 1350, everything: 6500 };

const dist = process.argv[2];
if (!dist) {
  console.error(
    "Usage: node tools/repo/check-download.mjs <built game directory>",
  );
  process.exit(2);
}

const html = readFileSync(join(dist, "index.html"), "utf8");
const named = new Set(
  [
    ...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="\.\/([^"?]+)/g),
  ].map(([, name]) => name),
);
const files = [...named].map((name) => {
  const bytes = readFileSync(join(dist, name));
  // Hosts compress text. Models and images are compressed already.
  return {
    name,
    script: name.endsWith(".js"),
    kB: (/\.(js|css|svg)$/.test(name) ? gzipSync(bytes) : bytes).length / 1000,
  };
});
const sum = (list) => list.reduce((total, file) => total + file.kB, 0);
const totals = {
  scripts: sum(files.filter((file) => file.script)),
  everything: sum(files),
};

for (const { name, kB } of files.sort((a, b) => b.kB - a.kB))
  console.log(`${kB.toFixed(0).padStart(6)} kB  ${name}`);
let failed = !files.some((file) => file.script);
if (failed) console.error("index.html names no script. Is this a build?");
for (const [what, limit] of Object.entries(budgetKB)) {
  const over = totals[what] > limit;
  failed ||= over;
  (over ? console.error : console.log)(
    `${what}: ${totals[what].toFixed(0)} kB of ${limit} kB${over ? ", over budget" : ""}`,
  );
}
process.exit(failed ? 1 : 0);
