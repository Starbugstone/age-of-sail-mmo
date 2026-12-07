// Fallback typing for `.vue` imports in tools that use plain TypeScript (typescript-eslint's type-aware
// rules). vue-tsc resolves the real component files first, so this never weakens `npm run typecheck`.
declare module '*.vue' {
  import type { DefineComponent } from 'vue';

  const component: DefineComponent;
  export default component;
}
