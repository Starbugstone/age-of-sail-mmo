import { describe, expect, it } from 'vitest';
import type { WorldQuery } from '@aos/contracts';
import parity from '@shared/data/economy/event-parity.json';
import region from '@shared/data/world/lab-region/manifest.json';
import { LabTradeAuthority } from './authority';
import { contractPay, contracts } from './contracts';
import { patrol } from './patrol';
import { regionalEvents } from './regionalDay';
import { SAVE_KEY, serializeSave } from './save';
import { data, FakeShip, MemoryStorage, moored, velastra } from './testSupport';

const world: WorldQuery = {
  bounds: region.bounds,
  elevationAt: (x, z) => (x > 500 && x < 2000 && z > -600 ? -30 : -80),
};
const today = { utcDay: 0, seed: 0 },
  tomorrow = { utcDay: 20799, seed: 59644 };
const draw = (d: typeof today) => regionalEvents(data.regionId, d);
function voyage() {
  const ship = new FakeShip(),
    storage = new MemoryStorage();
  const reload = () => new LabTradeAuthority(data, ship, storage);
  const lab = reload();
  lab.applyRegionalDay(world, today);
  return { lab, ship, storage, reload };
}

describe('regional calendar', () => {
  it.each(parity.vectors)('replays the PHP reference for $utcDay-$seed', (v) => {
    expect(regionalEvents(parity.regionId, v)).toEqual(v);
  });
  it('derives independent schedules from region, day and public seed', () => {
    const schedule = draw(today);
    for (const variant of [draw({ ...today, seed: 1 }), draw({ ...today, utcDay: 1 }), regionalEvents('other', today)])
      expect(schedule.merchantSeed).not.toEqual(variant.merchantSeed);
    expect(draw(today)).toEqual(schedule);
    for (const bad of [NaN, Infinity, -1, 2 ** 32, 0.3, '2', null]) {
      for (const key of ['utcDay', 'seed']) expect(() => draw({ ...today, [key]: bad })).toThrow(RangeError);
    }
  });
  it('publishes the new schedule and grounds together, rejecting stale and unsafe draws without writes', () => {
    const { lab, storage } = voyage();
    const previous = lab.data;
    const schedule = lab.schedule;
    expect(lab.applyRegionalDay(world, { ...today, seed: 123 })).toBe(false);
    expect(() => lab.applyRegionalDay({ ...world, elevationAt: () => 12 }, tomorrow)).toThrow(/Unsafe fishing ground/);
    expect(lab.schedule).toBe(schedule);
    expect(lab.data).toBe(previous);
    expect(lab.applyRegionalDay(world, tomorrow)).toBe(true);
    expect(lab.applyRegionalDay(world, today)).toBe(false);
    expect(lab.data.grounds).not.toEqual(previous.grounds);
    expect(lab.snapshot().regionalDay).toEqual(tomorrow);
    expect(storage.writes).toBe(0);
  });
  it('keeps accepted rescue coordinates and premium through rotation, reload and settlement', () => {
    const { lab, ship, reload } = voyage();
    expect(lab.dock().ok).toBe(true);
    expect(lab.snapshot().contracts).toMatchObject({ canBrowse: false, site: null, featured: null, distanceM: null });
    ship.atTavern = () => true;
    const old = lab.snapshot().contracts;
    expect(old.featured).toBe('rescue');
    expect(lab.contract({ action: 'accept', kind: 'rescue', id: 1 }).ok).toBe(true);
    ship.atTavern = () => false;
    expect(lab.undock().ok).toBe(true);
    lab.applyRegionalDay(world, tomorrow);
    expect(lab.snapshot().contracts.site).toEqual(old.site);
    const game = reload();
    game.applyRegionalDay(world, tomorrow);
    expect(game.loadProblem).toBeNull();
    expect(game.snapshot().contracts).toMatchObject({
      canBrowse: false,
      site: old.site,
      featured: null,
      active: { premium: true },
    });
    ship.ship = moored(contracts.rescue.sites[draw(tomorrow).rescueIndex]!.pos);
    expect(game.contract({ action: 'line', id: 2 }).ok).toBe(false);
    ship.ship = moored(old.site!.pos);
    expect(game.snapshot().contracts.distanceM).toBe(0);
    expect(game.contract({ action: 'line', id: 2 }).ok).toBe(true);
    ship.time = 9;
    game.observe();
    ship.ship = moored(velastra.harbour);
    expect(game.dock().ok).toBe(true);
    expect(game.snapshot().contracts).toMatchObject({ site: old.site, canClaim: false, atDestination: true });
    ship.atTavern = () => true;
    expect(game.contract({ action: 'deliver', id: 3 }).ok).toBe(true);
    ship.atTavern = () => false;
    expect(game.snapshot().contracts).toMatchObject({ site: null, featured: null, distanceM: null });
    expect(reload().state().purseMinor).toBe(data.startingPurseMinor + contractPay('rescue', true, true));
    expect(reload().snapshot().contracts.last).toMatchObject({ bonus: true, premium: true });
    ship.atTavern = () => true;
    expect(game.snapshot().contracts).toMatchObject({
      site: contracts.rescue.sites[draw(tomorrow).rescueIndex],
      featured: 'catch',
    });
    expect(game.contract({ action: 'accept', kind: 'rescue', id: 4 }).ok).toBe(true);
    expect(game.snapshot().contracts.active?.premium).toBeUndefined();
  });
  it('keeps the previous schedule on an active pursuit after midnight and reconnect', () => {
    const { lab, ship, storage, reload } = voyage();
    ship.ship = moored(patrol.centre);
    lab.observe();
    const e = lab.state().encounter!;
    expect(e.rushAfterSec).toBe(16);
    const loaded = reload();
    loaded.applyRegionalDay(world, tomorrow);
    expect(loaded.schedule?.rushAfterSec).toBe(14);
    for (let i = 1; i <= 325; i++) {
      ship.time = i / 20;
      loaded.observe(1 / 20);
      if (ship.time < 16) expect(loaded.state().encounter?.rush).toBeUndefined();
    }
    expect(loaded.state().encounter?.rush?.stage).toBe('approach');
    expect(reload().loadProblem).toBeNull();
    for (const rushAfterSec of [null, 13, 19, 14.1, '14']) {
      storage.setItem(SAVE_KEY, serializeSave({ ...lab.state(), encounter: { ...e, rushAfterSec } as typeof e }));
      expect(reload().loadProblem).toBeTruthy();
    }
  });
});
