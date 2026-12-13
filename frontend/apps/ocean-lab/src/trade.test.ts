import { describe, expect, it, vi } from 'vitest';
import { knotsToMs, type ShipMotionState } from '@aos/contracts';
import { freshSave, loadLabTradeData, serializeSave } from '@aos/trade-lab';
import { dayPhaseAt, loadLabWildlife, wildlifeEvents, type WildlifeWeather } from '@aos/wildlife';
import { netPose } from '@aos/ships';
import { createLabTrade, fishingChartPlaces, readNets } from './trade';

const data = loadLabTradeData();
const shoal = data.ground('banco-dei-tonni')!;
const breeze: WildlifeWeather[] = [
  { seaState: 'breeze', effectiveUtcSec: Number.MIN_SAFE_INTEGER, visibilityM: 12500 },
];
const summerDay = () => ({ season: 'summer' as const, dayPhase: dayPhaseAt(10) });
const schedule = loadLabWildlife();
const tunaAt = (utc: number) =>
  wildlifeEvents(schedule, breeze, summerDay, utc, shoal.centre, shoal.radiusM).some(
    (e) => e.speciesId === 'bluefin-tuna',
  );

function motion(patch: Partial<ShipMotionState> = {}): ShipMotionState {
  return {
    pos: { ...shoal.centre },
    headingRad: 0,
    speedMs: 0,
    yawRateRadS: 0,
    sails: 'furled',
    sailFill: 0,
    grounded: false,
    ...patch,
  };
}

describe('lab trading composition', () => {
  it('uses the equipped hold immediately after a shipyard switch and across reloads', ({ onTestFinished }) => {
    let saved = serializeSave({ ...freshSave(data), dockedAt: 'velastra', purseMinor: 130_000 });
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => saved,
        setItem(_key: string, value: string) {
          saved = value;
        },
      },
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const open = () =>
      createLabTrade({
        motion: () => motion({ pos: { x: 125, z: 43 } }),
        timeSec: () => 0,
        calendar: summerDay,
        feedingBout: () => false,
      });
    const trade = open();
    const sack = { side: 'buy', commodityId: 'grain', quantity: 1 } as const;
    expect(trade.outfit('lateen-coaster').ok).toBe(true);
    expect(trade.trade({ ...sack, quantity: 340 }).ok).toBe(true);
    expect(trade.trade(sack)).toMatchObject({ ok: false, reason: 'The hold has room for 0 sacks.' });

    const restored = open();
    expect(restored.loadProblem).toBeNull();
    expect(restored.snapshot().hold).toMatchObject({ capacityKg: 17_000, usedKg: 17_000 });
    expect(restored.outfit('hero-merchant').ok).toBe(true);
    expect(restored.trade(sack).ok).toBe(true);
    expect(restored.snapshot().hold).toMatchObject({ capacityKg: 120_000, usedKg: 17_050 });
  });

  it('times the shoal feeding bout by the shared wildlife schedule (the journey uses t=3540)', () => {
    // Summer daylight, breeze: the first tuna boil on the Banco runs 3524–3732 s.
    expect(tunaAt(3523)).toBe(false);
    expect(tunaAt(3540)).toBe(true);
    expect(tunaAt(3731)).toBe(true);
    expect(tunaAt(3732)).toBe(false);
  });

  it('labels the charted fishing grounds on the chart (ports come from @aos/world)', () => {
    expect(fishingChartPlaces(data)).toEqual([
      {
        id: 'banco-dei-tonni',
        name: 'Banco dei Tonni',
        kind: 'fishing-ground',
        pos: { x: 1500, z: -2500 },
        radiusM: 300,
      },
      {
        id: 'secca-dei-franti',
        name: 'Secca dei Franti',
        kind: 'fishing-ground',
        pos: { x: 1060, z: -220 },
        radiusM: 130,
      },
    ]);
  });

  it('reads position, speed, anchor and time from the simulation, and docks at Astra’s berths', () => {
    let m = motion();
    let time = 3540;
    const bouts: number[] = [];
    const authority = createLabTrade(
      {
        motion: () => m,
        timeSec: () => time,
        calendar: summerDay,
        feedingBout: (centre, radiusM, species, utc) => {
          bouts.push(utc);
          return species.includes('bluefin-tuna') && tunaAt(utc);
        },
      },
      data,
    );
    // Not holding yet: a setting anchor at 3 kn is not "anchored".
    m = motion({ speedMs: knotsToMs(3), anchor: { phase: 'setting', point: shoal.centre, weighRemainingSec: 0 } });
    expect(authority.cast().ok).toBe(false);
    m = motion({ speedMs: knotsToMs(3), anchor: { phase: 'holding', point: shoal.centre, weighRemainingSec: 0 } });
    expect(authority.cast()).toMatchObject({ ok: true, receipt: { bout: true, startSec: 3540 } });
    expect(bouts.at(-1)).toBe(3540);
    time += 120;
    expect(authority.haul().ok).toBe(true);
    // Settlement berths from the buildings (Astra, 0275fb3): ship centre 5.3 m off the jetty face.
    for (const [id, pos] of [
      ['velastra', { x: 125, z: 43 }],
      ['torre-grigia', { x: 2123, z: -1395 }],
    ] as const) {
      m = motion({ pos });
      expect(authority.dock(id)).toMatchObject({ ok: true, receipt: { settlementId: id } });
    }
  });
});

it('draws the trade authority through an early refusal, full haul, cooldown, recast and both foul paths', () => {
  let ship = motion(),
    time = 0;
  const trade = createLabTrade(
    { motion: () => ship, timeSec: () => time, calendar: summerDay, feedingBout: () => true },
    data,
  );
  const nets = () => netPose(readNets(trade, ship.pos));
  expect(nets().phase).toBe('idle');
  trade.cast();
  expect(nets().phase).toBe('cast');
  time = 30;
  expect(trade.haul().ok).toBe(false);
  expect(nets().phase).toBe('soak');
  time = 60;
  expect(nets().phase).toBe('ready');
  time = 120;
  expect(nets().phase).toBe('full');
  const haul = trade.haul();
  expect(haul.ok).toBe(true);
  if (!haul.ok) throw Error(haul.reason);
  expect(nets()).toMatchObject({ phase: 'haul', catchUnits: haul.receipt.units });
  expect(trade.haul().ok).toBe(false);
  time += 9;
  expect(nets().phase).toBe('cooldown');
  time += 300;
  expect(nets().phase).toBe('idle');
  for (const action of ['observe', 'haul'] as const) {
    ship = motion();
    trade.cast();
    time += 65;
    ship = motion({ speedMs: 2 });
    trade[action]();
    expect(nets()).toMatchObject({ phase: 'fouled', catchUnits: 0 });
    time += 6;
    expect(nets().phase).toBe('idle');
  }
  trade.resetSave();
  expect(nets().phase).toBe('idle');
});
