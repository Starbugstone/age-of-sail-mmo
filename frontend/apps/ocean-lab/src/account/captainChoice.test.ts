import { describe, expect, it } from 'vitest';
import type { CaptainRoster } from '@aos/game-api';
import { captainChoice } from './captainChoice';

const roster = (captains: CaptainRoster['captains']): CaptainRoster => ({
  activeCaptainId: captains.find((c) => c.active)?.id ?? null,
  limit: 3,
  captains,
  captainsUrl: '/account/captains',
});

describe('captainChoice', () => {
  it('sails the active captain under their own name', () => {
    const value = roster([
      { id: 1, name: 'Ada Rossi', active: false },
      { id: 2, name: 'Calico Jack', active: true },
    ]);
    expect(captainChoice({ ok: true, value }, 'Ada Rossi')).toEqual({
      kind: 'sail',
      captainId: 2,
      name: 'Calico Jack',
    });
  });

  it('sails the captain the tab was opened for', () => {
    const value = roster([
      { id: 1, name: 'Ada Rossi', active: false },
      { id: 2, name: 'Calico Jack', active: true },
    ]);
    expect(captainChoice({ ok: true, value }, 'Ada Rossi', '1', '2')).toEqual({
      kind: 'sail',
      captainId: 1,
      name: 'Ada Rossi',
    });
  });

  it('sends an account without captains to commission one', () => {
    expect(captainChoice({ ok: true, value: roster([]) }, 'Ada Rossi')).toEqual({
      kind: 'commission',
      url: '/account/captains?first=1',
    });
  });

  it('sails under the account name when the list cannot be read', () => {
    expect(captainChoice({ ok: false, error: { kind: 'network' } }, 'Ada Rossi')).toEqual({
      kind: 'sail',
      captainId: null,
      name: 'Ada Rossi',
    });
  });
});
