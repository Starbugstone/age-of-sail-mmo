import { describe, expect, it } from 'vitest';
import { knotsToMs, type DayPhase } from '@aos/contracts';
import { LabTradeAuthority, loadLabTradeData, MAX_MINOR, MAX_TRADE_UNITS } from '@aos/trade-lab';
import { contractDestinations, contractObjective } from './contractView';
import {
  comparePortPrices,
  dockPresentation,
  fishingPresentation,
  holdMassLabel,
  maxTradeQuantities,
} from './tradePresentation';

const data = loadLabTradeData();

function fixture(dayPhase: DayPhase = 'day') {
  const ship = { pos: { x: 125, z: 43 }, speedMs: 0, anchored: false };
  let clock = 0;
  let atTavern = false;
  const authority = new LabTradeAuthority(
    data,
    {
      reading: () => ship,
      atTavern: () => atTavern,
      simTimeSec: () => clock,
      capacityKg: () => 120_000,
      calendar: () => ({ dayPhase, season: 'summer' }),
      feedingBout: () => true,
    },
    null,
  );
  return { ship, authority, visit: (here: boolean) => (atTavern = here), setClock: (next: number) => (clock = next) };
}

describe('trade HUD presentation', () => {
  it('only recommends destinations for town notices or the active job, skipping resting banks', () => {
    const { authority, ship, setClock, visit } = fixture('night');
    const banks = () => contractDestinations('catch', authority.snapshot(), data, ship.pos).map((p) => p.name);
    expect(banks()).toEqual([]);
    expect(authority.dock().ok).toBe(true);
    expect(banks()).toEqual([]);
    visit(true);
    expect(banks()).toEqual(['Secca dei Franti']);
    expect(authority.contract({ action: 'accept', kind: 'catch', id: 1 }).ok).toBe(true);
    visit(false);
    expect(authority.undock().ok).toBe(true);
    expect(contractDestinations('rescue', authority.snapshot(), data, ship.pos)).toEqual([]);
    expect(contractDestinations('warrant', authority.snapshot(), data, ship.pos)).toEqual([]);
    ship.pos = data.ground('banco-dei-tonni')!.centre;
    expect(banks()).toEqual(['Secca dei Franti']);
    expect(fishingPresentation(authority.snapshot().fishing)).toMatchObject({
      enabled: false,
      status: 'No catch at this hour',
    });
    ship.pos = data.ground('secca-dei-franti')!.centre;
    expect(authority.cast().ok).toBe(true);
    setClock(120);
    expect(authority.haul().ok).toBe(true);
    expect(banks()).toEqual(['Torre Grigia']);
    ship.pos = data.settlement('torre-grigia')!.harbour;
    expect(authority.dock().ok).toBe(true);
    const moored = authority.snapshot();
    expect(moored.contracts).toMatchObject({ atDestination: true, canClaim: false, canAccept: false });
    expect(contractObjective(moored.contracts.active!, moored)).toContain('visit the tavern');
    visit(true);
    const tavern = authority.snapshot();
    expect(tavern.contracts.canClaim).toBe(true);
    expect(contractObjective(tavern.contracts.active!, tavern)).toContain('5 baskets');
    expect(authority.contract({ action: 'deliver', id: tavern.contracts.nextId }).ok).toBe(true);
    expect(authority.snapshot().contracts.active).toBeNull();
    expect(banks()).toEqual([]);
    setClock(420);
    expect(banks()).toEqual(['Secca dei Franti']);
  });
  it('only offers docking when eligible and shows the authority’s refusal when under way', () => {
    const { authority, ship } = fixture();
    ship.speedMs = knotsToMs(1);
    expect(dockPresentation(authority.snapshot())).toEqual({
      action: '',
      reason: 'Slow below 1 kn or anchor to dock at Velastra.',
    });
    ship.anchored = true;
    expect(dockPresentation(authority.snapshot())).toEqual({ action: 'Dock at Velastra', reason: '' });
    authority.dock();
    expect(dockPresentation(authority.snapshot())).toEqual({ action: '', reason: '' });
    authority.undock();
    ship.pos = { x: 0, z: -1470 };
    expect(dockPresentation(authority.snapshot())).toEqual({ action: '', reason: 'No harbour in reach.' });
  });

  it('counts down to haul, marks full nets and formats the ground’s rest time', () => {
    const { authority, ship, setClock } = fixture();
    const fishing = () => fishingPresentation(authority.snapshot().fishing);
    expect(fishing()).toBeNull();
    ship.pos = { x: 1500, z: -2500 };
    expect(fishing()).toMatchObject({
      action: 'cast',
      name: 'Banco dei Tonni',
      cue: 'Birds working · tuna breaking',
      enabled: true,
    });
    expect(authority.cast().ok).toBe(true);
    expect(fishing()).toMatchObject({ action: 'haul', enabled: false, button: 'Haul in 1:00', status: 'Nets out' });
    setClock(59.99);
    expect(fishing()).toMatchObject({ enabled: false, button: 'Haul in 0:01' });
    setClock(60);
    expect(fishing()).toMatchObject({ enabled: true, button: 'Haul', status: 'Ready to haul' });
    setClock(120);
    expect(fishing()).toMatchObject({ enabled: true, button: 'Haul', status: 'Nets full' });
    expect(authority.haul().ok).toBe(true);
    setClock(168);
    expect(fishing()).toMatchObject({ action: 'cast', name: 'Banco dei Tonni rests · 4:12', enabled: false });
    setClock(420);
    expect(fishing()).toMatchObject({ action: 'cast', name: 'Banco dei Tonni', enabled: true });
  });

  it('limits buys by purse and room, and sales by the units aboard and quote bounds', () => {
    const { authority } = fixture();
    authority.dock();
    const oil = authority.snapshot().market.find((row) => row.commodityId === 'olive-oil')!;
    expect(maxTradeQuantities(oil, 30_000)).toEqual({ buy: 166, sell: 0 });
    expect(maxTradeQuantities({ ...oil, room: 20, held: 15 }, 30_000)).toEqual({ buy: 20, sell: 15 });
    expect(maxTradeQuantities({ ...oil, room: 0, held: 2 }, 30_000)).toEqual({ buy: 0, sell: 2 });
    expect(maxTradeQuantities({ ...oil, held: 3, sellMinor: MAX_MINOR }, 179)).toEqual({ buy: 0, sell: 1 });
    expect(maxTradeQuantities({ ...oil, buyMinor: MAX_MINOR }, 2 * MAX_MINOR)).toEqual({ buy: 1, sell: 0 });
    expect(maxTradeQuantities({ ...oil, room: 20_000, held: 20_000 }, MAX_MINOR)).toEqual({
      buy: MAX_TRADE_UNITS,
      sell: MAX_TRADE_UNITS,
    });
    expect(holdMassLabel(7200, 120_000)).toBe('7.2 of 120 t');
  });

  it('compares public prices and only shows the resale margin with a known price', () => {
    const { authority } = fixture();
    authority.dock();
    const { market } = authority.snapshot();
    const price = (id: string, book = data) =>
      comparePortPrices(
        book,
        'velastra',
        market.find((row) => row.commodityId === id)!,
      );
    expect(price('olive-oil')).toEqual({ label: 'Cheap here', margin: { port: 'Torre Grigia', minor: 85 } });
    expect(price('grain')).toEqual({ label: 'Dear here', margin: { port: 'Torre Grigia', minor: -140 } });
    expect(price('timber')).toEqual({ label: 'Neutral', margin: { port: 'Torre Grigia', minor: -80 } });
    expect(price('olive-oil', { ...data, price: () => undefined })).toEqual({ label: 'Neutral', margin: null });
  });
});
