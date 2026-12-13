import { describe, expect, it } from 'vitest';
import { newCommandId } from './onlineTrade';

describe('newCommandId', () => {
  it('matches the server key format and does not repeat', () => {
    const ids = new Set(Array.from({ length: 200 }, newCommandId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });
});
