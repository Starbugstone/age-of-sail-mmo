import { afterEach, expect, it, vi } from 'vitest';
import { Coast } from './geography';
import { Navigator } from './navigator';

const sea = new Coast(new Int32Array());
const origin = { x: 0, z: 0 };
const far = { x: 16000, z: 0 };
const next = { x: 20000, z: 0 };
const workers: FakeWorker[] = [];
class FakeWorker {
  constructor() {
    workers.push(this);
  }
  onmessage!: (result: { data: unknown }) => void;
  onerror!: () => void;
  postMessage = vi.fn();
  terminate = vi.fn();
}
afterEach(() => {
  vi.unstubAllGlobals();
  workers.length = 0;
});

it('cancels superseded orders and ignores a late worker result or failure', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('window', globalThis);
  const nav = new Navigator();
  const first = nav.plot(sea, origin, far);
  const second = nav.plot(sea, origin, next);
  expect(await first).toBeNull();
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
  workers[0]!.onmessage({ data: { stops: [far] } });
  workers[0]!.onerror();
  workers[1]!.onmessage({ data: { stops: [next] } });
  expect(await second).toEqual({ stops: [next] });
  const pending = nav.plot(sea, origin, far);
  nav.cancel();
  expect(await pending).toBeNull();
  expect(workers[1]!.terminate).toHaveBeenCalledOnce();
});
it('keeps clear local orders usable when the worker fails', async () => {
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('window', globalThis);
  const nav = new Navigator();
  const pending = nav.plot(sea, origin, far);
  workers[0]!.onerror();
  expect(await pending).toHaveProperty('error');
  const near = { x: 150, z: 0 };
  expect(await nav.plot(sea, origin, near)).toEqual({ stops: [near] });
  expect(workers).toHaveLength(1);
});
