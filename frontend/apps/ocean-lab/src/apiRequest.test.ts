import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiRequest, forgetAnswers, onLostAnswer } from './apiRequest';

const body = (serverTimeMs: number, purse = 5) =>
  JSON.stringify({ serverTimeMs, board: { observedAt: serverTimeMs, purse } });
const T = 1797987391717;
const answer = (text: string, tag: string, at: number) =>
  new Response(text, { headers: { ETag: tag, 'X-Server-Time': String(at) } });
const unchanged = (at: number) => new Response(null, { status: 304, headers: { 'X-Server-Time': String(at) } });
const send = vi.fn<typeof fetch>();
const headers = (call: number) => send.mock.calls[call]![1]!.headers as Record<string, string>;

beforeEach(() => {
  send.mockReset();
  vi.stubGlobal('fetch', send);
  vi.stubGlobal('window', new EventTarget());
});
afterEach(() => {
  forgetAnswers();
  vi.unstubAllGlobals();
});

it('names the answer it holds and reads a 304 as that answer at the new time', async () => {
  send.mockResolvedValueOnce(answer(body(T), 'W/"abcdefghijklmnopqrstuv-gzip"', T));
  send.mockResolvedValueOnce(unchanged(T + 60000)).mockResolvedValueOnce(unchanged(T + 120000));
  send.mockResolvedValueOnce(answer(body(T + 180000, 9), '"zzzzzzzzzzzzzzzzzzzzzz"', T + 180000));
  await apiRequest('markets/gn-1');
  expect(headers(0)).not.toHaveProperty('If-None-Match');
  for (const at of [T + 60000, T + 120000]) {
    const { ok, status, body: read } = await apiRequest('markets/gn-1');
    expect({ ok, status, read }).toEqual({ ok: true, status: 200, read: JSON.parse(body(at)) as unknown });
  }
  expect(headers(1)['If-None-Match']).toBe('"abcdefghijklmnopqrstuv"');
  expect((await apiRequest('markets/gn-1')).body).toEqual(JSON.parse(body(T + 180000, 9)));
});

it('shares a read between two views, but not across an order', async () => {
  const waiting: ((r: Response) => void)[] = [];
  send.mockImplementation(() => new Promise((done) => waiting.push(done)));
  const before = [apiRequest('captain/inventory'), apiRequest('captain/inventory')];
  expect(send).toHaveBeenCalledTimes(1);
  const order = apiRequest('markets/gn-1', { method: 'POST', body: { units: 1 } });
  const after = apiRequest('captain/inventory');
  expect(send).toHaveBeenCalledTimes(3);
  waiting[0]!(new Response('{"purse":10}'));
  waiting[1]!(new Response('{}'));
  waiting[2]!(new Response('{"purse":8}'));
  const [a, b] = await Promise.all(before);
  expect(a!.body).toEqual({ purse: 10 });
  expect(a!.body).not.toBe(b!.body);
  await order;
  expect((await after).body).toEqual({ purse: 8 });
});

it('forgets every answer when the session ends', async () => {
  const signedOut = vi.fn();
  window.addEventListener('aos:unauthorized', signedOut);
  send.mockResolvedValueOnce(answer(body(T), '"abcdefghijklmnopqrstuv"', T));
  await apiRequest('captain/pins');
  send.mockResolvedValueOnce(new Response('{"error":{}}', { status: 401 }));
  expect((await apiRequest('captain/pins')).ok).toBe(false);
  expect(signedOut).toHaveBeenCalledOnce();
  send.mockResolvedValueOnce(answer(body(T), '"abcdefghijklmnopqrstuv"', T));
  await apiRequest('captain/pins');
  expect(headers(2)).not.toHaveProperty('If-None-Match');
});

it('sends orders as JSON, never as a cached read, and reads a broken body as null', async () => {
  send.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
  expect(await apiRequest('captain/pins/ab', { method: 'DELETE' })).toEqual({ status: 502, ok: false, body: null });
  expect(send.mock.calls[0]![0]).toBe('/api/v1/captain/pins/ab');
  expect(send.mock.calls[0]![1]).toMatchObject({ method: 'DELETE', body: '{}', cache: 'no-store' });
  expect(headers(0)['Content-Type']).toBe('application/json');
});

it.each([
  ['no body', 200, '', 1],
  ['half a body', 200, '{"receipt":', 1],
  ['a server error', 503, '{"error":{}}', 1],
  ['a receipt', 200, '{"receipt":{}}', 0],
  ['a refusal', 409, '{"error":{}}', 0],
  ['nothing to say', 204, null, 0],
] as const)('counts an order answered with %s as lost or not', async (_, status, text, times) => {
  const lost = vi.fn();
  const stop = onLostAnswer(lost);
  send.mockImplementation(async () => new Response(text, { status }));
  await apiRequest('captain/calling');
  expect(lost, 'a read changes nothing').not.toHaveBeenCalled();
  await apiRequest('captain/calling', { method: 'POST' });
  stop();
  expect(lost).toHaveBeenCalledTimes(times);
});
