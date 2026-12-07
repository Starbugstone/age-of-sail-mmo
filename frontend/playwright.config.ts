import { defineConfig } from '@playwright/test';

// Smoke and correctness only. Headless Chromium renders WebGL in software (SwiftShader),
// so frame times measured here are never performance evidence.
//
// Targets, in order of precedence:
// - LAB_URL: an already running lab (Docker `make e2e` points it at the ocean-lab dev server).
// - E2E_SERVE_BUILD=1: Playwright serves the built lab (`npm run build` first) with `vite preview`. Used by CI.
// - otherwise the local dev server on http://127.0.0.1:5174 (`npm run dev:lab`).
const PREVIEW_PORT = 4173;
const serveBuild = !process.env.LAB_URL && process.env.E2E_SERVE_BUILD === '1';
const baseURL = process.env.LAB_URL ?? (serveBuild ? `http://127.0.0.1:${PREVIEW_PORT}` : 'http://127.0.0.1:5174');

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    viewport: { width: 1600, height: 900 },
    trace: 'retain-on-failure',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  ...(serveBuild
    ? {
        webServer: {
          command: `npm run preview -w apps/ocean-lab -- --host 127.0.0.1 --port ${PREVIEW_PORT} --strictPort`,
          url: baseURL,
          timeout: 60_000,
          reuseExistingServer: false,
        },
      }
    : {}),
});
