import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renewBerth } from './berth';
import { dock, HarbourRefusal } from './harbour';
import { helm, read } from './marketRequest';
import { SESSION_ENDED, SIGNED_IN_AGAIN } from '../sessionEvents';

const send = vi.fn<typeof fetch>();
const refusal = (status: number, code: string) => Response.json({ error: { code, message: 'Not now.' } }, { status });
const moored = (epoch = 5) => Response.json({ port: 'gn-1', epoch });
const paths = () => send.mock.calls.map(([url]) => url as string);
const asked = vi.fn();
const signInAgain = () => window.dispatchEvent(new Event(SIGNED_IN_AGAIN));
/** The renewal, with every pause in it over at once. */
async function renew(lies = () => true) {
  const renewed = renewBerth((ms) => {
    asked(ms);
    return dock('gn-1', 5, ms);
  }, lies);
  await vi.runAllTimersAsync();
  return renewed;
}
const note = (epoch: number) => read('market-notes', { commandId: 'c-1', epoch, seller: 2, offerId: 'o-1' });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', send);
});
afterEach(() => {
  send.mockReset();
  asked.mockClear();
  helm.epoch = helm.moored = helm.waited = undefined;
  vi.useRealTimers();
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
  window.addEventListener(SESSION_ENDED, () => setTimeout(signInAgain, 100));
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
  const start = Date.now();
  await expect(renew()).resolves.toBe(false);
  expect(send).toHaveBeenCalledTimes(6);
  expect(Date.now() - start).toBeLessThanOrEqual(30_000);
});

it('gives up after half a minute, also when each request takes its whole time', async () => {
  send.mockImplementation(async () => {
    await new Promise((done) => setTimeout(done, asked.mock.lastCall![0] as number));
    throw new DOMException('timed out', 'TimeoutError');
  });
  const start = Date.now();
  await expect(renew()).resolves.toBe(false);
  expect(Date.now() - start).toBeLessThanOrEqual(30_000);
  expect(asked.mock.calls.length).toBeGreaterThan(2);
});

it('keeps her berth while the captain has yet to sign in again', async () => {
  send.mockResolvedValueOnce(refusal(401, 'unauthenticated'));
  const renewed = renewBerth(
    (ms) => dock('gn-1', 5, ms),
    () => true,
  );
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(send, 'asks nothing before that').toHaveBeenCalledTimes(1);
  send.mockResolvedValueOnce(refusal(503, 'busy')).mockResolvedValueOnce(moored());
  signInAgain();
  await vi.runAllTimersAsync();
  await expect(renewed).resolves.toBe(true);
});

it('ends the mooring of a guest whose session is gone', async () => {
  send.mockResolvedValueOnce(refusal(401, 'unauthenticated'));
  const ended = vi.fn();
  void renewBerth(
    (ms) => dock('gn-1', 5, ms),
    () => true,
    true,
  ).then(ended);
  await vi.runAllTimersAsync();
  expect(ended).toHaveBeenCalledWith(false);
  expect(helm.moored).toBeUndefined();
});

it('does not wait for a sign-in once she has left', async () => {
  let there = true;
  send.mockImplementationOnce(async () => {
    there = false;
    return refusal(401, 'unauthenticated');
  });
  const ended = vi.fn();
  void renewBerth(
    (ms) => dock('gn-1', 5, ms),
    () => there,
  ).then(ended);
  await vi.runAllTimersAsync();
  expect(ended).toHaveBeenCalledWith(false);
});

it('stops asking once she has left, or has a newer lease', async () => {
  let there = true;
  send.mockImplementation(async () => {
    there = false;
    throw new TypeError('offline');
  });
  expect(await renew(() => there)).toBe(false);
  expect(send).toHaveBeenCalledTimes(1);
});

it('holds an order from the quay until the berth is renewed', async () => {
  let answer = (_: Response) => {};
  send
    .mockImplementationOnce(() => new Promise((done) => (answer = done)))
    .mockImplementation(async () => Response.json({ ok: 1 }));
  const renewed = renew();
  const order = note(5);
  await read('market-notes');
  expect(paths(), 'a read does not wait').toEqual(['/api/v1/movement/dock/gn-1', '/api/v1/market-notes']);
  answer(moored());
  await renewed;
  await order;
  expect(paths()).toHaveLength(3);
  expect(helm.moored).toBeUndefined();
});

// An earlier try may have filled, so the words claim nothing about the order.
it.each([true, false])('lets a waiting order go by the newest renewal (kept: %s)', async (kept) => {
  let lease = 2;
  send.mockRejectedValueOnce(new TypeError('offline'));
  const first = renewBerth(
    (ms) => dock('gn-1', 2, ms),
    () => lease === 2,
  );
  const order = note(3).then(
    () => true,
    () => false,
  );
  await vi.advanceTimersByTimeAsync(500);
  // She comes back under another lease while the first renewal pauses.
  lease = 3;
  send.mockResolvedValueOnce(kept ? moored(3) : refusal(409, 'out_of_range')).mockResolvedValue(moored(3));
  const second = renewBerth(
    (ms) => dock('gn-1', 3, ms),
    () => true,
  );
  await vi.runAllTimersAsync();
  expect(await Promise.all([first, second, order])).toEqual([kept, kept, kept]);
  expect(helm.waited).toBe(true);
  expect(paths().filter((path) => path.endsWith('market-notes'))).toHaveLength(kept ? 1 : 0);
});

it.each([
  ['the harbour refuses', () => refusal(409, 'out_of_range'), true],
  ['she left before the harbour answered', () => moored(), false],
])('does not send the waiting order when %s', async (_, answer, stays) => {
  let there = true;
  send.mockImplementationOnce(async () => {
    there = stays;
    return answer();
  });
  const renewed = renew(() => there);
  const order = expect(note(5)).rejects.toThrow(
    'The mooring ended. Your last order was not confirmed. Check your purse and hold.',
  );
  expect(await renewed).toBe(false);
  await order;
  expect(helm.waited).toBe(true);
  expect(paths()).toEqual(['/api/v1/movement/dock/gn-1']);
});

it.each(['superseded', 'helm_required'])('says that an order of an older helm was not made (%s)', async (code) => {
  send.mockImplementation(async () => refusal(409, code));
  helm.epoch = 5;
  await expect(note(4)).rejects.toMatchObject({
    code,
    message: expect.stringContaining('It was not made.') as string,
  });
  await expect(note(5)).rejects.toMatchObject({ code, message: 'Not now.' });
});

it('keeps the status and the words of the harbour', async () => {
  send.mockResolvedValueOnce(refusal(409, 'captain_unknown'));
  const e = await dock('gn-1', 5).catch((error: unknown) => error);
  expect(e).toBeInstanceOf(HarbourRefusal);
  expect(e).toMatchObject({ status: 409, code: 'captain_unknown' });
  expect((e as Error).message).toContain('Reload the game.');
});
