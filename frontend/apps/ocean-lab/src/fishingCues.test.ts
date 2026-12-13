import { describe, expect, it } from 'vitest';
import type { WildlifeEvent } from '@aos/contracts';
import { dailyFishingGrounds, loadLabTradeData } from '@aos/trade-lab';
import { dayPhaseAt, loadLabWildlife, wildlifeEvents, type WildlifeWeather } from '@aos/wildlife';
import region from '@shared/data/world/lab-region/manifest.json';
import { FISHING_CUE_SPECIES, cueGroundAt, honestCues, type CueGround } from './fishingCues';

const grounds = loadLabTradeData().grounds;
const banco = grounds.find((g) => g.id === 'banco-dei-tonni')!;
const schedule = loadLabWildlife();
const breeze: WildlifeWeather[] = [
  { seaState: 'breeze', effectiveUtcSec: Number.MIN_SAFE_INTEGER, visibilityM: 12500 },
];
const calendar =
  (hour: number, season: 'summer' | 'winter' = 'summer') =>
  () => ({ season, dayPhase: dayPhaseAt(hour) });
const eventsAt = (
  utc: number,
  centre = banco.centre,
  history = breeze,
  hour = 10,
  season: 'summer' | 'winter' = 'summer',
) => wildlifeEvents(schedule, history, calendar(hour, season), utc, centre, 3000);
/** The catch's own question, as the lab asks it. */
const bout =
  (utc: number, history = breeze, hour = 10, season: 'summer' | 'winter' = 'summer') =>
  (ground: CueGround, speciesId: string) =>
    wildlifeEvents(schedule, history, calendar(hour, season), utc, ground.centre, ground.radiusM).some(
      (e) => e.speciesId === speciesId,
    );
const tuna = (events: readonly WildlifeEvent[]) => events.filter((e) => e.speciesId === 'bluefin-tuna');

function shoal(x: number, z: number): WildlifeEvent {
  return {
    key: `test/${x}/${z}`,
    speciesId: 'bluefin-tuna',
    layer: 'cell',
    startUtcSec: 0,
    endUtcSec: 600,
    count: 40,
    track: { kind: 'loiter', centre: { x, z }, radiusM: 0, periodSec: 0 },
  };
}

describe('honest fishing cues', () => {
  it('knows the tuna as a fishing cue and the Banco as its ground', () => {
    expect([...FISHING_CUE_SPECIES]).toEqual(['bluefin-tuna']);
    expect(cueGroundAt(grounds, 'bluefin-tuna', banco.centre)?.id).toBe('banco-dei-tonni');
    expect(
      cueGroundAt(grounds, 'bluefin-tuna', { x: banco.centre.x + banco.radiusM + 1, z: banco.centre.z }),
    ).toBeUndefined();
    // The reef lists no cue species: a boil over it would be a lie.
    const reef = grounds.find((g) => g.id === 'secca-dei-franti')!;
    expect(cueGroundAt(grounds, 'bluefin-tuna', reef.centre)).toBeUndefined();
  });

  it('shows the boil on the Banco exactly while the schedule has the bout there (3524–3732 s)', () => {
    for (let utc = 3400; utc <= 3800; utc += 1) {
      const inBout = utc >= 3524 && utc < 3732;
      const shown = tuna(honestCues(eventsAt(utc), grounds, utc, bout(utc)));
      expect(shown.length, `at ${utc}`).toBe(inBout ? 1 : 0);
      expect(bout(utc)(banco, 'bluefin-tuna'), `bout at ${utc}`).toBe(inBout);
    }
  });

  it('keeps the scheduled boil inside the daily Banco even when its centre shifts off the tuna anchor', () => {
    const daily = dailyFishingGrounds(
      { bounds: region.bounds, elevationAt: (x) => (x < 0 ? -80 : -30) },
      { utcDay: 0, seed: 0 },
    );
    const shoal = daily.find((g) => g.kind === 'shoal')!;
    const utc = 1782;
    expect(bout(utc)(shoal, 'bluefin-tuna')).toBe(true);
    const shown = tuna(honestCues(eventsAt(utc, shoal.centre), daily, utc, bout(utc)));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.track).toMatchObject({ kind: 'loiter', centre: { x: -2500, z: -2500 } });
  });

  it('never shows a boil where nobody can fish, though the schedule has tuna there', () => {
    // A long summer morning seen from well south of the Banco: tuna feed at several open-sea
    // anchors, and none of those boils is drawn.
    let scheduled = 0;
    for (let utc = 0; utc < 6 * 3600; utc += 30) {
      const south = { x: 1500, z: -3500 };
      const events = eventsAt(utc, south);
      const away = tuna(events).filter((e) => e.track.kind === 'loiter' && e.track.centre.z !== banco.centre.z);
      scheduled += away.length;
      const shown = honestCues(events, grounds, utc, bout(utc));
      for (const e of tuna(shown))
        expect(cueGroundAt(grounds, e.speciesId, (e.track as { centre: typeof south }).centre)?.id).toBe(banco.id);
      // Everything that is not a fishing cue passes through untouched.
      expect(shown.filter((e) => e.speciesId !== 'bluefin-tuna')).toEqual(
        events.filter((e) => e.speciesId !== 'bluefin-tuna'),
      );
    }
    expect(scheduled).toBeGreaterThan(0);
  });

  it('asks the catch’s question: no bout, no boil, wherever the fish are', () => {
    const onGround = shoal(banco.centre.x + 50, banco.centre.z - 40),
      offGround = shoal(banco.centre.x + 400, banco.centre.z),
      dolphins = { ...shoal(0, 0), speciesId: 'bottlenose-dolphin' };
    const asked: string[] = [];
    const yes = (g: CueGround, id: string) => (asked.push(`${g.id}/${id}`), true);
    expect(honestCues([onGround, offGround, dolphins], grounds, 10, yes)).toEqual([onGround, dolphins]);
    expect(asked).toEqual(['banco-dei-tonni/bluefin-tuna']);
    expect(honestCues([onGround, offGround, dolphins], grounds, 10, () => false)).toEqual([dolphins]);
    expect(honestCues([onGround], [], 10, yes)).toEqual([]);
    // With no cue in the list the same array comes back: nothing is copied at 2 Hz.
    const plain = [dolphins];
    expect(honestCues(plain, grounds, 10, yes)).toBe(plain);
  });

  it('follows day phase, season and sea state through the schedule', () => {
    // Night, winter and a storm: the schedule has no tuna, so there is no bout and no boil.
    const storm: WildlifeWeather[] = [
      { seaState: 'storm', effectiveUtcSec: Number.MIN_SAFE_INTEGER, visibilityM: 1500 },
    ];
    for (let utc = 3400; utc <= 3800; utc += 10) {
      expect(tuna(honestCues(eventsAt(utc, banco.centre, breeze, 1), grounds, utc, bout(utc, breeze, 1)))).toEqual([]);
      expect(
        tuna(
          honestCues(eventsAt(utc, banco.centre, breeze, 10, 'winter'), grounds, utc, bout(utc, breeze, 10, 'winter')),
        ),
      ).toEqual([]);
      expect(tuna(honestCues(eventsAt(utc, banco.centre, storm), grounds, utc, bout(utc, storm)))).toEqual([]);
    }
  });
});
