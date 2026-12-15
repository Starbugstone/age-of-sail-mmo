import { afterEach, expect, it, vi } from 'vitest';
import { fishingOrder } from './harbour';

afterEach(() => vi.unstubAllGlobals());

it('sends fishing as the five order fields, with no price limit (docs/api.md#markets)', async () => {
  const fetch = vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify({ receipt: { units: 2 }, board: { purse: 0, hold: {}, stock: {} } }))),
  );
  vi.stubGlobal('fetch', fetch);
  await fishingOrder('gn-3164603', 3, true);
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toMatch(/markets\/gn-3164603$/);
  const body = JSON.parse(init.body as string) as Record<string, unknown>;
  expect(Object.keys(body).sort()).toEqual(['commandId', 'commodity', 'epoch', 'side', 'units']);
  expect(body).toMatchObject({ side: 'cast', commodity: 'fresh-fish', units: 1, epoch: 3 });
});
