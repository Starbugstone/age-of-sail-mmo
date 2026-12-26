import type { Page } from '@playwright/test';

/**
 * Write the prices of the ports nearest Venice, and any named ones, into the solo captain's market
 * book, as if they had just docked there. A new captain knows only five ports, too few to exercise
 * the finder. Uses the page's own modules, so it needs the dev server; reload the page afterwards.
 */
export function seedMarketBook(page: Page, { nearest = 250, named = [] as string[] } = {}) {
  return page.evaluate(
    async ([count, extra]) => {
      const load = (path: string) => import(/* @vite-ignore */ path) as Promise<unknown>;
      const { learnPrices } = (await load('/src/atlas/soloBook.ts')) as {
        learnPrices(store: Storage, port: string, source: 'docked', observedAt: number): string;
      };
      const { towns } = (await load('/src/atlas/directory.ts')) as {
        towns: { id: string; name: string; pos: { x: number; z: number } }[];
      };
      const home = towns.find((t) => t.name === 'Venice')!.pos;
      const away = (t: (typeof towns)[number]) => Math.hypot(t.pos.x - home.x, t.pos.z - home.z);
      const ports = [
        ...[...towns].sort((a, b) => away(a) - away(b)).slice(0, count),
        ...towns.filter((t) => extra.includes(t.name)),
      ];
      for (const port of ports) learnPrices(localStorage, port.id, 'docked', Date.now());
    },
    [nearest, named] as const,
  );
}
