/**
 * The empty landings of atlas.json, as a file of their own. Only the opened chart shows them, so the
 * start imports the towns by name and leaves these 23 kB out. See docs/client.md#loading.
 */
declare module '@shared/data/world/mediterranean/atlas.json?sites' {
  import type atlas from '@shared/data/world/mediterranean/atlas.json';
  export const sites: (typeof atlas)['sites'];
}
