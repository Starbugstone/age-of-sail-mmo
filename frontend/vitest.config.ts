import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@shared': fileURLToPath(new URL('../shared', import.meta.url)) } },
  test: {
    // e2e/review holds the visual review's own rules (shot list, pairing, PNG reading): plain Node code.
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts', 'e2e/review/*.test.ts'],
    environment: 'node',
    // Long simulations take seconds. The default 5 s fails them on a busy machine.
    testTimeout: 20_000,
  },
});
