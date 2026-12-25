import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renewBerth } from './berth';
import { dock, HarbourRefusal } from './harbour';
import { helm, read } from './marketRequest';

const send = vi.fn<typeof fetch>();
const refusal = (status: number, code: string) => Response.json({ error: { code, message: 'Not now.' } }, { status });
const moored = () => Response.json({ port: 'gn-1', epoch: 5 });
const paths = () => send.mock.calls.map(([url]) => url as string);
const pause = vi.fn(async (_ms: number) => {});
const renew = (lies = () => true) => renewBerth(() => dock('gn-1', 5), lies, pause);

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', send);
});
afterEach(() => {
  send.mockReset();
  pause.mockClear();
  helm.epoch = helm.moored = undefined;
  vi.unstubAllGlobals();
});

it.each<[string, () => Response]>([
  [
    'no answer',
    () => {
      throw new TypeError('offline');
    },
  ],
  [
    'a timeout',
    () => {
      throw new DOMException('timed out', 'TimeoutError');
    },
  ],
  ['a busy harbour', () => refusal(429, 'rate_limited')],
  ['a slow server', () => refusal(408, 'timeout')],
  ['a broken server', () => refusal(503, 'busy')],
  ['a session that is being renewed', () => refusal(401, 'unauthenticated')],
  ['a lease that ended again', () => refusal(409, 'lease_expired')],
])('asks for the berth again after %s', async (_, fail) => {
  send
    .mockImplementationOnce(async () => fail())
    .mockImplementationOnce(async () => fail())
    .mockResolvedValueOnce(moored());
  expect(await renew()).toBe(true);
  expect(send).toHaveBeenCalledTimes(3);
});

it('ends the mooring at a real refusal, or when the harbour never answers', async () => {
  send.mockResolvedValueOnce(refusal(409, 'out_of_range'));
  await expect(renew()).resolves.toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
  send.mockReset().mockRejectedValue(new TypeError('offline'));
  await expect(renew()).resolves.toBe(false);
  expect(send).toHaveBeenCalledTimes(6);
  expect(pause.mock.calls.reduce((sum, [ms]) => sum + ms, 0)).toBe(30_000);
});

it('stops asking once she has left, or has a newer lease', async () => {
  let there = true;
  send.mockImplementation(async () => {
    there = false;
    throw new TypeError('offline');
  });
  expect(await renew(() => there), 'the mooring is no longer its business').toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
});

it('holds an order from the quay until the berth is renewed', async () => {
  let answer = (_: Response) => {};
  send
    .mockImplementationOnce(() => new Promise((done) => (answer = done)))
    .mockImplementation(async () => Response.json({ ok: 1 }));
  const renewed = renew();
  const order = read('market-notes', { commandId: 'c-1', epoch: 5, seller: 2, offerId: 'o-1' });
  await read('market-notes');
  expect(paths(), 'a read does not wait').toEqual(['/api/v1/movement/dock/gn-1', '/api/v1/market-notes']);
  answer(moored());
  await renewed;
  await order;
  expect(paths()).toHaveLength(3);
  expect(helm.moored).toBeUndefined();
});

it.each(['superseded', 'helm_required'])('says that an order of an older helm was not made (%s)', async (code) => {
  send.mockImplementation(async () => refusal(409, code));
  helm.epoch = 5;
  const order = (epoch: number) => read('market-notes', { commandId: 'c-1', epoch, seller: 2, offerId: 'o-1' });
  await expect(order(4)).rejects.toMatchObject({
    code,
    message: expect.stringContaining('It was not made.') as string,
  });
  await expect(order(5)).rejects.toMatchObject({ code, message: 'Not now.' });
});

it('keeps the status and the words of the harbour', async () => {
  send.mockResolvedValueOnce(refusal(409, 'captain_unknown'));
  const e = await dock('gn-1', 5).catch((error: unknown) => error);
  expect(e).toBeInstanceOf(HarbourRefusal);
  expect(e).toMatchObject({ status: 409, code: 'captain_unknown' });
  expect((e as Error).message).toContain('Reload the game.');
});
