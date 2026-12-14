import { describe, expect, it } from 'vitest';
import { activeCaptain, parseCaptainRoster } from './captains';

const body = {
  activeCaptainId: 12,
  limit: 3,
  captains: [
    { id: 4, name: 'Anne Bonny', active: false },
    { id: 12, name: 'Calico Jack', active: true },
  ],
  links: { captains: '/account/captains' },
};

describe('parseCaptainRoster', () => {
  it('reads the account captains and the active one', () => {
    const roster = parseCaptainRoster(body);
    expect(roster).toEqual({
      activeCaptainId: 12,
      limit: 3,
      captains: body.captains,
      captainsUrl: '/account/captains',
    });
    expect(roster && activeCaptain(roster)?.name).toBe('Calico Jack');
  });

  it('reads an account without captains', () => {
    const roster = parseCaptainRoster({ ...body, activeCaptainId: null, captains: [] });
    expect(roster?.captains).toEqual([]);
    expect(roster && activeCaptain(roster)).toBeNull();
  });

  it.each([
    ['not an object', []],
    ['a fractional limit', { ...body, limit: 2.5 }],
    ['a zero limit', { ...body, limit: 0 }],
    ['a string active id', { ...body, activeCaptainId: '12' }],
    ['a captain without a name', { ...body, captains: [{ id: 4, active: false }] }],
    ['an off-site captains link', { ...body, links: { captains: 'https://evil.test/' } }],
    ['a protocol-relative link', { ...body, links: { captains: '//evil.test/' } }],
    ['no links', { ...body, links: undefined }],
  ])('refuses %s', (_name, value) => {
    expect(parseCaptainRoster(value)).toBeNull();
  });
});
