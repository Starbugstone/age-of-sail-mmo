import { hash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig, type ProxyOptions } from 'vite';

// Vite copies public/ unchanged. Fingerprint the models and their external atlases at startup.
const assets = new URL('./public/assets/', import.meta.url);
const ships = readdirSync(new URL('ships/', assets)).filter((name) => /\.(glb|png)$/.test(name));
const modelHashes = Object.fromEntries(
  ['captain.glb', ...ships].map((name) => {
    const file = new URL(name === 'captain.glb' ? name : `ships/${name}`, assets);
    return [name, hash('sha256', readFileSync(file)).slice(0, 16)];
  }),
);

// Opt-in dev proxy for the shared-sea trial (?mp=1, docs/movement-sync.md): AOS_API_URL=http://host:port
// sends /api to that backend. The API keeps cookie sessions and refuses cross-origin JSON POSTs, so the
// proxy presents each request as coming from the backend's own origin. Unset, the lab has no API.
const apiTarget = process.env.AOS_API_URL ? new URL(process.env.AOS_API_URL).origin : null;
const apiProxy: Record<string, ProxyOptions> | undefined = apiTarget
  ? {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (req) => {
            if (req.getHeader('origin')) req.setHeader('origin', apiTarget);
            // Same origin as far as the backend can tell: the browser's fetch is same-origin here.
            if (req.getHeader('sec-fetch-site')) req.setHeader('sec-fetch-site', 'same-origin');
            req.removeHeader('referer');
          });
        },
      },
    }
  : undefined;

// Standalone ocean laboratory: no backend unless AOS_API_URL is set (above). Builds to static files.
export default defineConfig(({ command, isPreview, mode }) => ({
  // Docker and the host share node_modules, but Vite optimizes dependencies against different absolute paths.
  cacheDir:
    command === 'serve' && !isPreview
      ? `node_modules/.vite/${hash('sha256', import.meta.dirname).slice(0, 12)}`
      : undefined,
  base: './',
  plugins: [
    vue(),
    mode === 'fixtures' && {
      name: 'laboratory-fixture',
      transformIndexHtml: { order: 'pre', handler: (html) => html.replace('/src/main.ts', '/src/laboratory.ts') },
    },
  ],
  resolve: { alias: { '@shared': fileURLToPath(new URL('../../../shared', import.meta.url)) } },
  // Which checkout the server was started from, for the verification doctor (set by
  // .claude/skills/ocean-lab-verify/scripts through Docker Compose; empty otherwise).
  define: {
    __AOS_MODEL_HASHES__: JSON.stringify(modelHashes),
    __AOS_LAB_BUILD__: JSON.stringify({ checkout: process.env.LAB_CHECKOUT ?? '', sha: process.env.LAB_GIT_SHA ?? '' }),
  },
  // 'ocean-lab' is the Docker Compose hostname used by the Playwright runner.
  server: { port: 5174, strictPort: true, allowedHosts: ['ocean-lab'], fs: { allow: ['../../..'] }, proxy: apiProxy },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, sourcemap: true },
}));
