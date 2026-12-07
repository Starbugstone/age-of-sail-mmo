import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// Standalone ocean laboratory: no API, no backend. Builds to static files.
export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('../../../shared', import.meta.url)) } },
  // 'ocean-lab' is the Docker Compose hostname used by the Playwright runner.
  server: { port: 5174, strictPort: true, allowedHosts: ['ocean-lab'], fs: { allow: ['../../..'] } },
  build: { target: 'es2022', chunkSizeWarningLimit: 6000, sourcemap: true },
});
