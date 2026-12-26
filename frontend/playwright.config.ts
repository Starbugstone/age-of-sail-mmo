import { defineConfig, type Project } from '@playwright/test';

// Smoke and correctness only. Headless Chromium renders WebGL in software (SwiftShader),
// so frame times measured here are never performance evidence.
//
// Targets, in order of precedence:
// - LAB_URL: an already running lab (Docker `make e2e` points it at the ocean-lab dev server).
// - E2E_SERVE_BUILD=1: Playwright serves the built lab (`npm run build` first) with `vite preview`. Used by CI.
// - otherwise the local dev server on http://127.0.0.1:5174 (`npm run dev:lab`).
//
// Suites (AOS_E2E_SUITES, comma-separated, default "smoke" for `make e2e`):
//   smoke     boot and helm smoke test
//   ci        standalone production demo checks (no island fixture build)
//   health    readiness doctor used by `make lab-wait`
//   journeys  feature journeys (.claude/skills/ocean-lab-verify/journeys/)
//   capture   concept-art framings and comparison sheets (slow)
//   soak      long sail, frame stats and heap growth (slow)
//   online    front door and sign-in against a real backend (`make journeys-online`; not in "all"; those tagged @ci run in online.yml)
//   kraken    isolated signed-in group hunt (tools/kraken/local.sh)
//   duel      two signed-in helms, isolated local accounts (tools/duel/local.sh)
//   review    renders the fixed before/after shots of e2e/review/shots.json (`make review`; not in "all" or CI)
//   review-pair  pairs two rendered sets into sheets, an index and a report (no lab needed)
//   all       every demo suite above
const PREVIEW_PORT = 4173;
const serveBuild = !process.env.LAB_URL && process.env.E2E_SERVE_BUILD === '1';
const baseURL = process.env.LAB_URL ?? (serveBuild ? `http://127.0.0.1:${PREVIEW_PORT}` : 'http://127.0.0.1:5174');

const requested = new Set(
  (process.env.AOS_E2E_SUITES ?? 'smoke')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
// CI exercises the playable demo only. The files already run in "all". Of the journeys CI takes those tagged @ci.
const ciOnly = requested.has('ci');
if (ciOnly && requested.size > 1) throw new Error('Use AOS_E2E_SUITES=ci on its own.');
const MINUTE = 60_000;
const suites: Project[] = [
  { name: 'smoke', testMatch: 'ocean-lab.spec.ts' },
  { name: 'health', testMatch: 'health.spec.ts', timeout: 3 * MINUTE },
  {
    name: 'journeys',
    testIgnore: 'journeys-bank.spec.ts',
    testMatch: /journeys(-[a-z]+)?\.spec\.ts$/,
    timeout: 5 * MINUTE,
  },
  { name: 'capture', testMatch: 'capture.spec.ts', timeout: 20 * MINUTE },
  { name: 'soak', testMatch: 'soak.spec.ts', timeout: 60 * MINUTE },
];
if (ciOnly)
  suites.push({
    name: 'ci',
    testMatch: ['ocean-lab.spec.ts', 'journeys-shipyard.spec.ts', 'journeys-commissions.spec.ts'],
    grep: /(ocean-lab|journeys-shipyard)\.spec\.ts|@ci/,
    // One frame in software can take seconds, and a window opens or closes only with the next.
    expect: { timeout: 20_000 },
  });

// Shared rendering and sailing tests still use a separate island fixture bundle.
const fixtureDir = '../../lab-captures/fixture-build';
const fixtures =
  ciOnly || (requested.has('smoke') && requested.size === 1)
    ? []
    : [
        {
          command: `npm run build -w apps/ocean-lab -- --mode fixtures --outDir ${fixtureDir} --emptyOutDir && npm run preview -w apps/ocean-lab -- --outDir ${fixtureDir} --host 127.0.0.1 --port 4174 --strictPort --bypass-lock`,
          url: 'http://127.0.0.1:4174',
          timeout: 120000,
          reuseExistingServer: false,
        },
      ];
// The online build needs the backend and Mailpit, so "all" (the demo suites) leaves it out.
const online: Project = {
  name: 'online',
  testMatch: [
    'online.spec.ts',
    'journeys-bank.spec.ts',
    'journeys-market-book.spec.ts',
    'journeys-market-notes.spec.ts',
    'online-outposts.spec.ts',
    'online-commissions.spec.ts',
  ],
  timeout: 3 * MINUTE,
};
// The visual review (.claude/skills/ocean-lab-verify/journeys/visual-review.md) is run by review.sh:
// it renders the same shots on two commits, each shot at two presets, which takes over an hour.
// review.sh also runs this file and e2e/review/ inside the base commit's runner, so keep both free
// of imports the base may not have.
const review: Project[] = [
  { name: 'review', testMatch: 'review/render.spec.ts', timeout: 30 * MINUTE, retries: 1 },
  { name: 'review-pair', testMatch: 'review/pair.spec.ts', timeout: 5 * MINUTE },
];
const projects = [
  ...suites.filter((p) => requested.has('all') || requested.has(p.name ?? '')),
  ...(requested.has('online') ? [online] : []),
  ...(requested.has('kraken') ? [{ name: 'kraken', testMatch: 'online-kraken.spec.ts', timeout: 16 * MINUTE }] : []),
  ...(requested.has('duel') ? [{ name: 'duel', testMatch: 'online-duel.spec.ts', timeout: 10 * MINUTE }] : []),
  ...review.filter((p) => requested.has(p.name ?? '')),
];
if (projects.length === 0) {
  throw new Error(
    `AOS_E2E_SUITES="${process.env.AOS_E2E_SUITES}" matches no suite (smoke, health, journeys, capture, soak, online, kraken, duel, review, review-pair, all)`,
  );
}

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  // One software-GL browser at a time: parallel SwiftShader contexts starve each other of CPU.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  projects,
  use: {
    baseURL,
    viewport: { width: 1600, height: 900 },
    trace: 'retain-on-failure',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  ...(serveBuild
    ? {
        webServer: [
          {
            command: `npm run preview -w apps/ocean-lab -- --host 127.0.0.1 --port ${PREVIEW_PORT} --strictPort`,
            url: baseURL,
            timeout: 60_000,
            reuseExistingServer: false,
          },
          ...fixtures,
        ],
      }
    : {}),
});
