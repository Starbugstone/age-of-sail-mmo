import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { unpack } from './unpack';

const bytes = (data: Uint8Array) => new Uint8Array(data).buffer;

it('opens a gzipped model and leaves a plain one alone', async () => {
  const model = new Uint8Array(4096).map((_, i) => i % 7);
  model.set([0x67, 0x6c, 0x54, 0x46]);
  const plain = bytes(model);
  expect(await unpack(plain)).toBe(plain);
  expect(new Uint8Array(await unpack(bytes(gzipSync(model))))).toEqual(model);
  expect((await unpack(new ArrayBuffer(0))).byteLength).toBe(0);
});
