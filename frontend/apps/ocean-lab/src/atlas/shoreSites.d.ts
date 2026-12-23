/** The empty landings of atlas.json, split off by vite.config.ts. See docs/client.md#loading. */
declare module 'virtual:shore-sites' {
  import type atlas from '@shared/data/world/mediterranean/atlas.json';
  export const sites: (typeof atlas)['sites'];
}
