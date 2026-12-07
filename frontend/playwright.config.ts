import { defineConfig } from '@playwright/test';

// Smoke and correctness only. Headless Chromium renders WebGL in software (SwiftShader),
// so frame times measured here are never performance evidence.
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.LAB_URL ?? 'http://127.0.0.1:5174',
    viewport: { width: 1600, height: 900 },
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
});
