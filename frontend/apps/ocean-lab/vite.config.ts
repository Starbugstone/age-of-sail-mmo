import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// Standalone ocean laboratory: no API, no backend. Builds to static files.
export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('../../../shared', import.meta.url)) } },
  // Which checkout the server was started from, for the verification doctor (set by
  // .claude/skills/ocean-lab-verify/scripts through Docker Compose; empty otherwise).
  define: {
    __AOS_LAB_BUILD__: JSON.stringify({ checkout: process.env.LAB_CHECKOUT ?? '', sha: process.env.LAB_GIT_SHA ?? '' }),
  },
  // 'ocean-lab' is the Docker Compose hostname used by the Playwright runner.
  server: { port: 5174, strictPort: true, allowedHosts: ['ocean-lab'], fs: { allow: ['../../..'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, sourcemap: true },
});
