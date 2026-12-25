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
    // Babylon announces itself for every engine a test starts: 455 times in one run. Vitest may join several
    // messages, so a group that also holds another line stays.
    onConsoleLog: (log) => (/^(?:BJS - .* - Null engine\s*)+$/.test(log) ? false : undefined),
    // Over a second each on the CI runner. `npm run test:fast` and `test:watch` leave them out; `npm test`,
    // `npm run check` and CI run everything.
    tags: [{ name: 'slow', description: 'Takes over a second on the CI runner.' }],
  },
});
