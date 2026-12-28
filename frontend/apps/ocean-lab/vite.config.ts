import { hash } from 'node:crypto';
import { globSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import vue from '@vitejs/plugin-vue';
import { defineConfig, normalizePath, type Plugin, type ProxyOptions } from 'vite';

// Vite copies public/ unchanged. Fingerprint the models and their external atlases at startup.
const assets = new URL('./public/assets/', import.meta.url);
const models = ['ships/', 'world/landmarks/', 'kraken/'].flatMap((folder) =>
  readdirSync(new URL(folder, assets))
    .filter((name) => /\.(glb|png)$/.test(name))
    .map((name) => folder + name),
);
const modelHashes = Object.fromEntries(
  ['captain.glb', ...models].map((path) => {
    const file = new URL(path, assets);
    const name = path.slice(path.lastIndexOf('/') + 1);
    return [name, hash('sha256', readFileSync(file)).slice(0, 16)];
  }),
);

// Demo dev server only: opt-in proxy for the shared-sea trial (?mp=1, docs/movement-sync.md): AOS_API_URL=http://host:port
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

// Build modes (docs/client.md#online-mode). `npm run build` is the online game the host serves
// beside its Symfony backend; `npm run build:demo` is the browser-only demo for GitHub Pages and CI.
// A build must name one of them, so the host can never ship the demo by accident. `fixtures` is the
// test-only bundle of the old island lab for the Playwright regression suites.
const BUILD_MODES = ['online', 'demo', 'fixtures'];

// Dev server in online mode (`npm run dev:online`): same-origin backend pages and API through Vite.
// changeOrigin stays false so Symfony sees the dev origin as Host and ApiRequestGuard's same-origin
// check passes; never loosen the guard instead.
const BACKEND_PATHS =
  '^/(api|login|logout|register|verify-email|resend-verification|forgot-password|reset-password|account|admin)([/?]|$)';
const backendProxy = (target: string) => ({
  [BACKEND_PATHS]: { target, changeOrigin: false },
  '^/ui/': { target, changeOrigin: false },
});

const source = (path: string) => fileURLToPath(new URL('./src/' + path, import.meta.url));

/**
 * Names the file of each module that the start needs; the rest splits by itself. The engine and the
 * sea charts change less often than the game. In files of their own, a returning player keeps them
 * across releases. `helm` never imports the engine, so the interface appears before it has loaded.
 */
function startFile() {
  let shell: Set<string>, helm: Set<string>, voyage: Set<string>;
  return (id: string, graph: { getModuleInfo(id: string): { importedIds: string[] } | null }) => {
    function reach(entry: string) {
      const found = new Set([entry]);
      for (const next of found) graph.getModuleInfo(next)?.importedIds.forEach((dep) => found.add(dep));
      return found;
    }
    shell ??= reach(source('main.ts'));
    helm ??= reach(source('atlas/game.ts'));
    voyage ??= reach(source('atlas/sailing.ts'));
    if (shell.has(id) || !(helm.has(id) || voyage.has(id))) return null;
    if (/@babylonjs/.test(id)) return 'engine';
    if (/mediterranean\/(atlas|shipping)\.json|port-goods\.json/.test(id)) return 'charts';
    return !voyage.has(id) ? 'helm' : helm.has(id) ? 'shared' : 'voyage';
  };
}

/**
 * Start fetching the game with the page, not after the first script has run. Vite links only what
 * index.html imports statically, and the game itself is behind an import().
 */
const preloadGame: Plugin = {
  name: 'preload-game',
  transformIndexHtml: {
    order: 'post',
    handler(_html, { bundle }) {
      if (!bundle) return;
      const chunks = Object.values(bundle).filter((file) => file.type === 'chunk');
      const linked = new Set<string>();
      function link(fileName: string) {
        const chunk = chunks.find((c) => c.fileName === fileName);
        if (!chunk || chunk.isEntry || linked.has(fileName)) return;
        linked.add(fileName);
        chunk.imports.forEach(link);
      }
      for (const entry of ['atlas/game.ts', 'atlas/sailing.ts'].map(source))
        chunks.filter((c) => c.moduleIds.includes(entry)).forEach((c) => link(c.fileName));
      const files = [
        ...Object.keys(bundle).filter((name) => /\/shore-[^/]+\.bin$/.test(name)),
        ...['hero-merchant.glb', 'crew.glb', 'crew-cloth.png', 'shipwright.png', 'surfaces.png'].map(
          (name) => `assets/ships/${name}?v=${modelHashes[name]}`,
        ),
      ];
      return [
        ...[...linked].map((name) => ({
          tag: 'link',
          attrs: { rel: 'modulepreload', crossorigin: true, href: './' + name },
        })),
        ...files.map((name) => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'fetch', crossorigin: true, fetchpriority: 'low', href: './' + name },
        })),
      ];
    },
  },
};

/** The empty landings of the atlas, apart from the towns. Only the opened chart shows them, so the start leaves them out. */
const shoreSites: Plugin = {
  name: 'shore-sites',
  resolveId: (id) => (id === 'virtual:shore-sites' ? '\0' + id : undefined),
  load(id) {
    if (id !== '\0virtual:shore-sites') return;
    const atlas = new URL('../../../shared/data/world/mediterranean/atlas.json', import.meta.url);
    const { sites } = JSON.parse(readFileSync(atlas, 'utf8')) as { sites: unknown };
    return `export const sites = ${JSON.stringify(sites)};`;
  },
};

/**
 * Texts that only a later part shows, each as a module of its own: the text by the id of its row.
 * The game reads none of the `unused` fields.
 */
const laterTexts: Record<string, { file: string; rows: string; field: string; unused?: string[] }> = {
  'virtual:place-blurbs': {
    file: 'world/mediterranean/points-of-interest.json',
    rows: 'places',
    field: 'blurb',
    unused: ['accuracy', 'source', 'lat', 'lon'],
  },
  'virtual:goal-stories': { file: 'captain/log.json', rows: 'goals', field: 'story' },
};
const sharedData = normalizePath(fileURLToPath(new URL('../../../shared/data/', import.meta.url)));
type Row = { id: string } & Record<string, unknown>;
/** Takes those texts out of the shared data, with the notes and sources that are for whoever edits it. */
export const lightData: Plugin = {
  name: 'light-data',
  enforce: 'pre',
  resolveId: (id) => (id in laterTexts ? '\0' + id : undefined),
  load(id) {
    const text = laterTexts[id.slice(1)];
    if (!text) return;
    this.addWatchFile(sharedData + text.file);
    const rows = (JSON.parse(readFileSync(sharedData + text.file, 'utf8')) as Record<string, Row[]>)[text.rows]!;
    return `export default ${JSON.stringify(Object.fromEntries(rows.map((row) => [row.id, row[text.field]])))};`;
  },
  transform(code, id) {
    if (!id.startsWith(sharedData) || !id.endsWith('.json')) return;
    const { note, about, ...data } = JSON.parse(code) as Record<string, unknown>;
    const file = id.slice(sharedData.length);
    const texts = Object.values(laterTexts).filter((text) => text.file === file);
    // The rest stays as it is: some files are plain lists.
    if (note === undefined && about === undefined && !texts.length) return;
    for (const { rows, field, unused = [] } of texts)
      data[rows] = (data[rows] as Row[]).map((row) =>
        Object.fromEntries(Object.entries(row).filter(([key]) => key !== field && !unused.includes(key))),
      );
    return { code: JSON.stringify(data), map: null };
  },
};

/** Models shrink to about a third. `unpack` in @aos/contracts opens them. */
function packModels(): Plugin {
  let folder = '';
  return {
    name: 'pack-models',
    apply: 'build',
    configResolved(config) {
      folder = resolve(config.root, config.build.outDir, 'assets');
    },
    closeBundle() {
      // The wildlife view reads its own files.
      for (const name of globSync('**/*.glb', { cwd: folder, exclude: ['wildlife/**'] })) {
        const file = join(folder, name);
        writeFileSync(file, gzipSync(readFileSync(file), { level: 9 }));
      }
    },
  };
}

/**
 * The demo has no server. Stops its build when a server address reaches it, whether written in the app
 * or carried in by an import from a package that also holds the addresses.
 */
const demoWithoutServer: Plugin = {
  name: 'demo-without-server',
  generateBundle(_options, bundle) {
    const address = /\/api\/(?:v1|health)[\w/-]*/;
    const found = Object.values(bundle).flatMap((file) => {
      if (file.fileName.endsWith('.map')) return [];
      const text = file.type === 'chunk' ? file.code : file.source;
      const path = address.exec(typeof text === 'string' ? text : Buffer.from(text).toString('latin1'))?.[0];
      if (!path) return [];
      const modules = file.type === 'chunk' ? Object.entries(file.modules) : [];
      const from = modules.filter(([, module]) => address.test(module.code ?? '')).map(([id]) => id);
      return `  ${path} in ${from.join(', ') || file.fileName}`;
    });
    if (found.length)
      this.error(
        `The demo build carries server addresses:\n${found.join('\n')}\n` +
          'Call the server through src/apiRequest.ts or load the code from src/mode.ts. An address in a package the ' +
          'demo also imports needs /* @__PURE__ */ before its Object.freeze(), so the bundler can drop it.',
      );
  },
};

export default defineConfig(({ command, isPreview, mode }) => {
  if (command === 'build' && !BUILD_MODES.includes(mode)) {
    throw new Error(
      `Build the game with --mode online (npm run build) or --mode demo (npm run build:demo), not "${mode}".`,
    );
  }
  const proxy =
    command === 'serve' && !isPreview && mode === 'online'
      ? backendProxy(process.env.API_PROXY_TARGET || 'http://php:80')
      : apiProxy;
  return {
    // Docker and the host share node_modules, but Vite optimizes dependencies against different absolute paths.
    cacheDir:
      command === 'serve' && !isPreview
        ? `node_modules/.vite/${hash('sha256', import.meta.dirname).slice(0, 12)}`
        : undefined,
    base: './',
    plugins: [
      vue(),
      shoreSites,
      lightData,
      mode !== 'fixtures' && [preloadGame, packModels()],
      mode === 'demo' && demoWithoutServer,
      mode === 'fixtures' && {
        name: 'laboratory-fixture',
        transformIndexHtml: {
          order: 'pre',
          handler: (html: string) => html.replace('/src/main.ts', '/src/laboratory.ts'),
        },
      },
    ],
    resolve: { alias: { '@shared': fileURLToPath(new URL('../../../shared', import.meta.url)) } },
    // Which checkout the server was started from, for the verification doctor (set by
    // .claude/skills/ocean-lab-verify/scripts through Docker Compose; empty otherwise).
    define: {
      __AOS_MODEL_HASHES__: JSON.stringify(modelHashes),
      __AOS_LAB_BUILD__: JSON.stringify({
        checkout: process.env.LAB_CHECKOUT ?? '',
        sha: process.env.LAB_GIT_SHA ?? '',
      }),
    },
    // 'ocean-lab' is the Docker Compose hostname used by the Playwright runner.
    server: { port: 5174, strictPort: true, allowedHosts: ['ocean-lab'], fs: { allow: ['../../..'] }, proxy },
    build: {
      target: 'es2022',
      sourcemap: true,
      chunkSizeWarningLimit: 2200,
      // Apart from public/assets, so the host can cache every file in here for good (backend/public/.htaccess).
      assetsDir: 'build',
      rolldownOptions: {
        output: {
          codeSplitting: { includeDependenciesRecursively: false, groups: [{ name: startFile(), debugName: 'start' }] },
        },
      },
    },
  };
});
