/**
 * Build mode (docs/ocean-lab.md#online-mode). `npm run build` and `npm run dev:online` are online:
 * the game needs its server and signs captains in. The demo build (`npm run build:demo`), plain
 * `vite` dev and Vitest are the browser-only demo.
 */
export const ONLINE: boolean = import.meta.env.MODE === 'online';

// Vite writes MODE as a string literal, so the bundler folds each condition below and the demo
// build emits no online chunk. Keep every online-only import() here, behind its own inline test:
// a condition on ONLINE imported into another module is not folded before chunks are planned.
export const loadOnline = import.meta.env.MODE === 'online' ? () => import('./account/online') : null;
export const loadCaptainMenu = import.meta.env.MODE === 'online' ? () => import('./account/CaptainMenu.vue') : null;
export const loadGuestBanner = import.meta.env.MODE === 'online' ? () => import('./account/GuestBanner.vue') : null;
// The shared-sea trial (?mp=1) talks to /api/v1/movement: dev server and online build only, never the demo.
export const loadMultiplayer = import.meta.env.MODE !== 'demo' ? () => import('./multiplayer') : null;
