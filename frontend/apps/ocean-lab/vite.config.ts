import { hash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { rulesVersion } from './src/build/rulesVersion';

// Vite copies public/ unchanged. Fingerprint the models and their external atlases at startup.
const assets = new URL('./public/assets/', import.meta.url);
const ships = readdirSync(new URL('ships/', assets)).filter((name) => /\.(glb|png)$/.test(name));
const modelHashes = Object.fromEntries(
  ['captain.glb', ...ships].map((name) => {
    const file = new URL(name === 'captain.glb' ? name : `ships/${name}`, assets);
    return [name, hash('sha256', readFileSync(file)).slice(0, 16)];
  }),
);

// Build modes (docs/ocean-lab.md#online-mode). `npm run build` is the online game the host serves
// beside its Symfony backend; `npm run build:demo` is the browser-only demo for GitHub Pages and CI.
// A build must name one of them, so the host can never ship the demo by accident.
const BUILD_MODES = ['online', 'demo'];

// Dev server in online mode (`npm run dev:online`): same-origin backend pages and API through Vite.
// changeOrigin stays false so Symfony sees the dev origin as Host and ApiRequestGuard's same-origin
// check passes; never loosen the guard instead.
const BACKEND_PATHS =
  '^/(api|login|logout|register|verify-email|resend-verification|forgot-password|reset-password|account|admin)([/?]|$)';
const backendProxy = (target: string) => ({
  [BACKEND_PATHS]: { target, changeOrigin: false },
  '^/ui/': { target, changeOrigin: false },
});

export default defineConfig(({ command, isPreview, mode }) => {
  if (command === 'build' && !BUILD_MODES.includes(mode)) {
    throw new Error(
      `Build the game with --mode online (npm run build) or --mode demo (npm run build:demo), not "${mode}".`,
    );
  }
  const proxy =
    command === 'serve' && !isPreview && mode === 'online'
      ? backendProxy(process.env.API_PROXY_TARGET || 'http://php:80')
      : undefined;
  return {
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
      // Sent as X-Rules-Version by the online build (docs/api.md#captain).
      __AOS_RULES_VERSION__: JSON.stringify(
        rulesVersion(fileURLToPath(new URL('../../../shared/data', import.meta.url))),
      ),
      __AOS_LAB_BUILD__: JSON.stringify({
        checkout: process.env.LAB_CHECKOUT ?? '',
        sha: process.env.LAB_GIT_SHA ?? '',
      }),
    },
    // 'ocean-lab' is the Docker Compose hostname used by the Playwright runner.
    server: { port: 5174, strictPort: true, allowedHosts: ['ocean-lab'], fs: { allow: ['../../..'] }, proxy },
    build: { target: 'es2022', chunkSizeWarningLimit: 6000, sourcemap: true },
  };
});
