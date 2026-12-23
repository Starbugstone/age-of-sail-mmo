// ESLint flat config for the frontend workspace. Rules and their reasons: docs/quality.md.
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import pluginVue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import aos from './eslint/aos-rules.js';

// ---------------------------------------------------------------------------------------------
// Architecture rules (docs/client.md, "Packages"). ESLint does not merge options of the same rule across
// config objects, so every package gets one complete `no-restricted-imports` list built here.
// ---------------------------------------------------------------------------------------------

const babylonAny = {
  group: ['@babylonjs/*', '@babylonjs/**'],
  message: 'This code must stay renderer-independent: no Babylon.js.',
};
const babylonTypesOnly = { ...babylonAny, allowTypeImports: true, message: 'Contracts may import Babylon types only.' };
const vue = { group: ['vue', 'vue/**', '@vue/*', '@vue/**'], message: 'Vue belongs in @aos/ui and the apps only.' };
const babylonRoot = {
  regex: '^@babylonjs/(core|loaders)(/index(\\.js)?)?$',
  message:
    "Deep-import Babylon for bundle size, e.g. '@babylonjs/core/Meshes/Builders/groundBuilder' or " +
    "'@babylonjs/core/scene'. Keep side-effect imports Babylon needs (loaders, shaders).",
};
const otherPackagesExcept = (...allowed) => ({
  group: ['@aos/*', ...allowed.map((name) => `!@aos/${name}`)],
  message:
    allowed.length > 0
      ? `This package may depend on ${allowed.map((n) => '@aos/' + n).join(', ')} only. Compose packages in the app through @aos/contracts.`
      : '@aos/contracts is the base package and imports no other @aos package.',
});
const packageInternals = {
  // Second entries: the swell table, for the terrain worker (the main one loads Babylon), the carvings,
  // which load with the first ship that wears one, and the interface's stylesheet.
  group: ['@aos/*/**', '!@aos/ocean/dispersion', '!@aos/ships/carving', '!@aos/ui/theme.css'],
  message: 'Import a package through its entry point (@aos/<name>), not its internal files.',
};

const restrictImports = (...patterns) => ({
  '@typescript-eslint/no-restricted-imports': ['error', { patterns: [packageInternals, ...patterns] }],
});

// Browser-only globals (DOM, window, canvas...). Globals that Node also has are allowed.
const nodeAndEs = new Set([...Object.keys(globals.builtin), ...Object.keys(globals['shared-node-browser'])]);
const domGlobals = Object.keys(globals.browser)
  .filter((name) => !nodeAndEs.has(name))
  .map((name) => ({ name, message: 'Portable model code must not touch the DOM or browser APIs.' }));
const noDom = { 'no-restricted-globals': ['error', ...domGlobals] };

const PORTABLE_CONTRACTS = [
  'packages/contracts/src/model.ts',
  'packages/contracts/src/math.ts',
  'packages/contracts/src/wildlife.ts',
];

export default defineConfig([
  globalIgnores([
    '**/node_modules/',
    '**/dist/',
    'playwright-report/',
    'test-results/',
    'blob-report/',
    'lab-captures/',
    'apps/*/public/',
  ]),

  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  pluginVue.configs['flat/recommended'],

  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.vue'],
      },
    },
    plugins: { aos },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'aos/no-cross-package-relative': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      // `import { type A } from 'x'` keeps a side-effect import under verbatimModuleSyntax.
      '@typescript-eslint/no-import-type-side-effects': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      // Contract factories are async so implementations can load assets; placeholders need not await.
      '@typescript-eslint/require-await': 'off',
      eqeqeq: ['error', 'always'],
    },
  },

  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },

  // Node-side config and test-runner files.
  {
    files: ['*.config.{js,ts}', 'apps/*/vite.config.ts', 'eslint/**/*.js', 'e2e/**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
  },

  // --- Architecture boundaries -----------------------------------------------------------------
  {
    files: ['packages/contracts/src/**/*.ts'],
    rules: restrictImports(babylonTypesOnly, vue, otherPackagesExcept()),
  },
  {
    files: PORTABLE_CONTRACTS,
    rules: {
      ...restrictImports(babylonAny, vue, otherPackagesExcept(), {
        group: ['./runtime', './runtime.ts'],
        message: 'model.ts, math.ts and wildlife.ts stay portable (future PHP parity): no renderer contracts.',
      }),
      ...noDom,
    },
  },
  {
    files: ['packages/{sailing-model,wildlife,trade-lab,net-sync}/src/**/*.ts'],
    rules: { ...restrictImports(babylonAny, vue, otherPackagesExcept('contracts')), ...noDom },
  },
  {
    files: ['packages/{ocean,ships,world,wildlife-view}/src/**/*.ts'],
    rules: restrictImports(babylonRoot, vue, otherPackagesExcept('contracts')),
  },
  {
    // Web Audio only: no renderer, no UI framework.
    files: ['packages/audio/src/**/*.ts'],
    rules: restrictImports(babylonAny, vue, otherPackagesExcept('contracts')),
  },
  {
    // Typed same-origin fetch client: no renderer, no UI framework, no game rules.
    files: ['packages/game-api/src/**/*.ts'],
    rules: {
      ...restrictImports(babylonAny, vue, {
        group: ['@aos/*'],
        message: '@aos/game-api is the transport to the backend: it imports no other @aos package.',
      }),
      ...noDom,
    },
  },
  {
    files: ['packages/ui/src/**/*.{ts,vue}'],
    rules: restrictImports(babylonAny, otherPackagesExcept('contracts')),
  },
  {
    files: ['apps/*/src/**/*.{ts,vue}'],
    rules: restrictImports(babylonRoot),
  },

  {
    files: ['{apps,packages}/*/src/**/*.{ts,vue}'],
    // Tests check the curve against their own copy. These two packages import no @aos package.
    ignores: ['**/*.test.ts', 'packages/contracts/src/math.ts', 'packages/{net-sync,game-api}/**'],
    rules: { 'aos/shared-easing': 'error' },
  },
  {
    files: ['apps/*/src/**/*.{ts,vue}'],
    // The request helper, and the sign-in that only the online build loads (src/mode.ts).
    ignores: ['**/*.test.ts', 'apps/ocean-lab/src/apiRequest.ts', 'apps/ocean-lab/src/account/guestSea.ts'],
    rules: { 'aos/api-path-owner': 'error' },
  },

  // Tests may use the runner's globals and loose typing for fixtures.
  {
    files: ['**/*.test.ts', 'e2e/**/*.ts'],
    rules: { '@typescript-eslint/unbound-method': 'off' },
  },

  prettier,
]);
