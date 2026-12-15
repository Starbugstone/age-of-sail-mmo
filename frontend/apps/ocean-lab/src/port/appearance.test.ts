import { afterEach, expect, it, vi } from 'vitest';
import { appearance } from '../atlas/harbour';
import { memoryStore } from '../atlas/soloStore';
import { readLook, resolveLook, starterLook } from './appearance';

const look = { ...starterLook, coat: 'Juniper', female: true, beard: false } as const;

afterEach(() => vi.unstubAllGlobals());

it('keeps old figures and validates the new selection as a boolean', () => {
  for (const female of [null, 1, 'true', [], undefined]) {
    expect(readLook({ ...look, female })).toEqual({ ...look, female: false });
  }
  expect(readLook({ female: true })).toMatchObject({ female: true, beard: false });
  expect(readLook({ female: true, beard: true })).toMatchObject({ female: true, beard: true });
  expect(resolveLook(readLook(look))).toMatchObject({ female: true, beard: false, queue: true });
});

it('keeps the selected figure, colours and facial hair in a solo voyage', async () => {
  const solo = memoryStore();
  await appearance(false, solo, look);
  expect(await appearance(false, solo)).toEqual(look);
  expect(await appearance(false, memoryStore())).toEqual(starterLook);
});

it('reads and saves just the tab outfit, even before a captain has traded', async () => {
  const local = memoryStore();
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ look }))
    .mockResolvedValueOnce(Response.json({ captain: { look } }));
  vi.stubGlobal('fetch', send);
  expect(await appearance(true, local)).toEqual(look);
  expect(await appearance(true, local, look)).toEqual(look);
  expect(send).toHaveBeenNthCalledWith(1, '/api/v1/captain/look', expect.objectContaining({ method: 'GET' }));
  expect(send).toHaveBeenNthCalledWith(
    2,
    '/api/v1/captain/look',
    expect.objectContaining({ method: 'PUT', body: JSON.stringify({ look }) }),
  );
  expect(send).toHaveBeenCalledTimes(2);
  expect(await appearance(false, local)).toEqual(starterLook);
});
