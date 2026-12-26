import { describe, expect, it, vi } from 'vitest';
import { CAPTAIN_HEADER, captainFetch, tabCaptain } from './captainPin';

describe('tabCaptain', () => {
  it('prefers the captain the page was opened for', () => {
    expect(tabCaptain([4, 12, 15], 12, '15', '4')).toBe(15);
  });

  it('keeps the captain this tab sailed before a reload', () => {
    expect(tabCaptain([4, 12], 12, null, '4')).toBe(4);
  });

  it('falls back to the active captain', () => {
    expect(tabCaptain([4, 12], 12, null, null)).toBe(12);
  });

  it('ignores ids the account does not own and malformed values', () => {
    expect(tabCaptain([4, 12], 12, '99', 'abc')).toBe(12);
    expect(tabCaptain([4, 12], 12, '4.5', '-4')).toBe(12);
    expect(tabCaptain([4, 12], 12, '04', ' 4')).toBe(12);
  });

  it('has none for an account without captains', () => {
    expect(tabCaptain([], null, '4', null)).toBeNull();
  });
});

describe('captainFetch', () => {
  const origin = 'https://maestrale.test';
  const sent = () => {
    const inner = vi.fn<typeof fetch>(async () => new Response('{}'));
    return { inner, fetch: captainFetch(inner, 12, origin) };
  };
  const header = (inner: ReturnType<typeof sent>['inner']) =>
    new Headers(inner.mock.calls[0]?.[1]?.headers).get(CAPTAIN_HEADER);

  it.each([
    '/api/v1/movement/join',
    '/api/v1/bank',
    '/api/v1/bank/deposit',
    '/api/v1/bank/withdraw',
    '/api/v1/markets/gn-3164603',
    '/api/v1/markets/product/grain?ports=gn-3181051%2Cgn-3181402',
    '/api/v1/market-notes',
    '/api/v1/market-notes?port=gn-3164603',
    '/api/v1/outposts',
    '/api/v1/outposts/sant-andrea',
    '/api/v1/captain/look',
    '/api/v1/captain/log',
    '/api/v1/captain/company',
    '/api/v1/captain/calling',
    '/api/v1/captain/calling?port=gn-3164603',
    '/api/v1/captain/story/choice',
    '/api/v1/captain/story/finds',
    '/api/v1/captain/story/dress',
    '/api/v1/captain/inventory',
    '/api/v1/captain/pins',
    '/api/v1/captain/pins/0123456789abcdef0123456789abcdef',
    '/api/v1/market-book',
    `${origin}/api/v1/movement/sync`,
  ])('names the captain on %s', async (path) => {
    const { inner, fetch } = sent();
    await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    expect(header(inner)).toBe('12');
    expect(new Headers(inner.mock.calls[0]?.[1]?.headers).get('Content-Type')).toBe('application/json');
  });

  it.each([
    '/api/v1/captains',
    '/api/v1/market-notes/extra',
    '/api/v1/captain/guide',
    '/api/v1/captain/lookalike',
    '/api/v1/captain/pinsetter',
    '/api/v1/auth/session',
    'https://elsewhere.test/api/v1/movement/join',
    'https://elsewhere.test/api/v1/captain/look',
    '/assets/x.bin',
  ])('leaves %s alone', async (path) => {
    const { inner, fetch } = sent();
    await fetch(path, { method: 'GET' });
    expect(header(inner)).toBeNull();
  });

  it('names a guest tab, so it cannot act for a captain who signs in later', async () => {
    const inner = vi.fn<typeof fetch>(async () => new Response());
    await captainFetch(inner, 'guest', origin)('/api/v1/movement/intent', { method: 'POST' });
    expect(header(inner)).toBe('guest');
  });

  it('keeps a captain the request already names', async () => {
    const { inner, fetch } = sent();
    await fetch('/api/v1/movement/join', { headers: { [CAPTAIN_HEADER]: '4' } });
    expect(header(inner)).toBe('4');
  });
});
