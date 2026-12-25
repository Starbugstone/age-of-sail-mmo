import { describe, expect, it, vi } from 'vitest';
import { onLostAnswer } from '../apiRequest';
import { fetchTransport } from './transport';

describe('fetch transport', () => {
  it('posts same-origin JSON and returns the status with the parsed body', async () => {
    const calls: Array<[string, RequestInit]> = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response('{"serverTimeMs":5}', { status: 200 });
    }) as unknown as typeof fetch;
    const answer = await fetchTransport(fake).post('/api/v1/movement/sync', { epoch: 3 });
    expect(answer).toEqual({ status: 200, body: { serverTimeMs: 5 } });
    const [url, init] = calls[0]!;
    expect(url).toBe('/api/v1/movement/sync');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{"epoch":3}');
    expect(init.keepalive).toBe(false);
    await fetchTransport(fake).post('/api/v1/movement/voyage', { epoch: 3 });
    expect(calls[1]![1].keepalive).toBe(true);
  });

  it('hands error statuses through and survives a body that is not JSON', async () => {
    const fake = (async () => new Response('<html>502</html>', { status: 502 })) as unknown as typeof fetch;
    expect(await fetchTransport(fake).post('/api/v1/movement/leave', { epoch: 1 })).toEqual({
      status: 502,
      body: null,
    });
  });

  it.each([
    ['', 200, 1],
    ['{"plan":', 200, 1],
    ['{"plan":{}}', 200, 0],
    [null, 204, 0],
    ['{"error":{}}', 409, 0],
  ] as const)('says that the answer %j with status %i was lost, or not', async (text, status, times) => {
    const lost = vi.fn();
    const stop = onLostAnswer(lost);
    await fetchTransport(async () => new Response(text, { status })).post('/api/v1/movement/sync', {});
    stop();
    expect(lost).toHaveBeenCalledTimes(times);
  });

  it('rejects when no answer arrives in time', async () => {
    const hang = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as unknown as typeof fetch;
    await expect(fetchTransport(hang, 10).post('/api/v1/movement/join', {})).rejects.toThrow('aborted');
  });
});
