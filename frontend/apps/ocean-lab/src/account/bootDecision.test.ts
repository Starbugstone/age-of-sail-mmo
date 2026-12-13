import { describe, expect, it } from 'vitest';
import type { Account, ApiResult } from '@aos/game-api';
import { bootScreen, retryDelayMs } from './bootDecision';

const ada: Account = {
  id: 7,
  email: 'ada@example.test',
  displayName: 'Ada Rossi',
  emailVerified: true,
  admin: true,
  createdAt: '2026-12-13T09:00:00+00:00',
};

describe('bootScreen', () => {
  it.each<[string, ApiResult<Account | null>, string]>([
    ['200 authenticated', { ok: true, value: ada }, 'game'],
    ['200 anonymous', { ok: true, value: null }, 'front-door'],
    [
      '503',
      {
        ok: false,
        error: {
          kind: 'http',
          status: 503,
          code: 'http_error',
          message: '',
          fields: {},
          retryAfterSec: null,
          retryAfterMs: null,
          captain: null,
        },
      },
      'harbour-closed',
    ],
    [
      '404 (backend without the endpoint)',
      {
        ok: false,
        error: {
          kind: 'http',
          status: 404,
          code: 'not_found',
          message: '',
          fields: {},
          retryAfterSec: null,
          retryAfterMs: null,
          captain: null,
        },
      },
      'harbour-closed',
    ],
    ['non-JSON or malformed 200', { ok: false, error: { kind: 'invalid-response', status: 200 } }, 'harbour-closed'],
    ['network error', { ok: false, error: { kind: 'network' } }, 'harbour-closed'],
    ['timeout', { ok: false, error: { kind: 'timeout' } }, 'harbour-closed'],
  ])('%s → %s', (_name, result, screen) => {
    expect(bootScreen(result).screen).toBe(screen);
  });

  it('carries the captain into the game', () => {
    expect(bootScreen({ ok: true, value: ada })).toEqual({ screen: 'game', user: ada });
  });
});

describe('retryDelayMs', () => {
  it('doubles from 2 s and stops at a minute', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 50].map(retryDelayMs)).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000]);
  });

  it('treats nonsense as the first failure', () => {
    expect(retryDelayMs(0)).toBe(2000);
    expect(retryDelayMs(-3)).toBe(2000);
  });
});
