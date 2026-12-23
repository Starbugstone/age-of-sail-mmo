import type { ShipDress } from '@aos/contracts';
import { expect, it, vi } from 'vitest';
import { shipDress } from './shipDress';
import { turnOut } from './turnOut';

const CODE = '2.4.1.0.3.12';

function yard() {
  const ship = { setDress: vi.fn<(dress: ShipDress) => void>() };
  let arrive!: () => void;
  const load = vi.fn(
    () => new Promise<{ shipDress: typeof shipDress }>((done) => (arrive = () => done({ shipDress }))),
  );
  return { ship, load, arrive: () => arrive() };
}

it('loads nothing for a ship as the yard built her', () => {
  const { ship, load } = yard();
  void turnOut(ship, '', () => true, load);
  void turnOut(ship, undefined, () => true, load);
  expect(load).not.toHaveBeenCalled();
  expect(ship.setDress.mock.calls).toEqual([[{}], [{}]]);
});

it('hangs the ornaments when they arrive, on a ship that sailed without them', async () => {
  const { ship, load, arrive } = yard();
  const dressed = turnOut(ship, CODE, () => true, load);
  expect(ship.setDress).not.toHaveBeenCalled();
  arrive();
  await dressed;
  expect(ship.setDress).toHaveBeenCalledOnce();
  expect(ship.setDress.mock.calls[0]![0].carving?.name).toBe('dolphin|NINTH OF OCTOBER');
});

it('leaves a ship alone that is gone, or dressed otherwise, when they arrive', async () => {
  const { ship, load, arrive } = yard();
  let afloat = true;
  const dressed = turnOut(ship, CODE, () => afloat, load);
  afloat = false;
  arrive();
  await dressed;
  expect(ship.setDress).not.toHaveBeenCalled();
});

it('lets her sail undressed when they do not load', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { ship } = yard();
  await turnOut(
    ship,
    CODE,
    () => true,
    () => Promise.reject(Error('offline')),
  );
  expect(ship.setDress).not.toHaveBeenCalled();
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});
