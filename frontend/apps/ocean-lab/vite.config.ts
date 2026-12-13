import { hash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// Vite copies public/ unchanged. Fingerprint the models and their external atlases at startup.
const assets = new URL('./public/assets/', import.meta.url);
const ships = readdirSync(new URL('ships/', assets)).filter((name) => /\.(glb|png)$/.test(name));
const modelHashes = Object.fromEntries(
  ['captain.glb', ...ships].map((name) => {
    const file = new URL(name === 'captain.glb' ? name : `ships/${name}`, assets);
    return [name, hash('sha256', readFileSync(file)).slice(0, 16)];
  }),
);

// Standalone ocean laboratory: no API, no backend. Builds to static files.
export default defineConfig(({ command, isPreview }) => ({
  // Docker and the host share node_modules, but Vite optimizes dependencies against different absolute paths.
  cacheDir:
    command === 'serve' && !isPreview
      ? `node_modules/.vite/${hash('sha256', import.meta.dirname).slice(0, 12)}`
      : undefined,
  base: './',
  plugins: [vue()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('../../../shared', import.meta.url)) } },
  // Which checkout the server was started from, for the verification doctor (set by
  // .claude/skills/ocean-lab-verify/scripts through Docker Compose; empty otherwise).
  define: {
    __AOS_MODEL_HASHES__: JSON.stringify(modelHashes),
    __AOS_LAB_BUILD__: JSON.stringify({ checkout: process.env.LAB_CHECKOUT ?? '', sha: process.env.LAB_GIT_SHA ?? '' }),
  },
  // 'ocean-lab' is the Docker Compose hostname used by the Playwright runner.
  server: { port: 5174, strictPort: true, allowedHosts: ['ocean-lab'], fs: { allow: ['../../..'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, sourcemap: true },
}));
