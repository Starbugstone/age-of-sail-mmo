import { describe, expect, it, vi } from 'vitest';
import { parseGuestStart, startGuestVoyage } from './guestSea';

describe('parseGuestStart', () => {
  it('accepts a new or repeated guest and reports refusals with their code', () => {
    expect(parseGuestStart(201, { guest: { label: 'Guest 1000' } })).toEqual({
      ok: true,
      guest: { label: 'Guest 1000' },
    });
    expect(parseGuestStart(200, { guest: { label: 'Guest 1000' } })).toMatchObject({ ok: true });
    expect(parseGuestStart(403, { error: { code: 'guest_play_closed', message: 'Closed.' } })).toEqual({
      ok: false,
      status: 403,
      code: 'guest_play_closed',
      message: 'Closed.',
    });
    expect(parseGuestStart(201, { guest: { label: 7 } })).toMatchObject({ ok: false, code: 'http_201' });
  });
});

describe('the guest requests', () => {
  it('send no identity: an empty JSON body with the session cookie', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ guest: { label: 'Guest 2345' } }), { status: 201 }));
    expect(await startGuestVoyage(fetch)).toEqual({ ok: true, guest: { label: 'Guest 2345' } });
    expect(fetch).toHaveBeenCalledWith('/api/v1/auth/guest', expect.objectContaining({ method: 'POST', body: '{}' }));
  });

  it('report no answer as a network refusal, so the voyage sails solo', async () => {
    expect(await startGuestVoyage(vi.fn(async () => Promise.reject(new Error('offline'))))).toMatchObject({
      ok: false,
      code: 'network',
    });
  });
});
