import { expect, it } from 'vitest';
import type { ShipMotionState } from '@aos/contracts';
import stays from '@shared/data/pve/kraken-schedule-parity.json';
import strikes from '@shared/data/pve/kraken-strike-parity.json';
import rules from '@shared/data/pve/kraken-online.json';
import { pairs } from '../armament';
import { Battle } from './battle';
import { breachDraw, openWaters } from './schedule';

it('finds every Kraken where the server puts him, at every hour', () => {
  for (const { seed, now, open } of stays.cases) expect(openWaters(now, seed)).toEqual(open);
  expect(new Set(stays.cases.flatMap((c) => c.open.map((w) => w.name))).size).toBe(4);
});

it('breaches a hunt in the same water, at the same pace, as the server', () => {
  const at = (x: number, z: number, headingRad: number): ShipMotionState => ({
    pos: { x, z },
    headingRad,
    speedMs: 0,
    yawRateRadS: 0,
    sails: 'furled',
    sailFill: 0,
    grounded: false,
  });
  // The headings of StrikeParityTest, three waves each.
  const poses = strikes.passes.map(({ ship }, i) => at(ship.x, ship.z, [0, 1.1, 2.6, -2.2][Math.floor(i / 3)]!));
  const battle = new Battle(poses[0]!, undefined, {
    centre: { x: 0, z: 0 },
    guns: pairs.slice(0, 1),
    limitSec: 720,
    draw: (wave, salt) => breachDraw(62345 * rules.periodMs, wave, salt),
  });
  for (const [i, pass] of strikes.passes.entries()) {
    const { course, wave } = battle.snapshot();
    expect(wave).toBe(i + 1);
    expect(course.kind).toBe(pass.kind);
    for (const [ours, theirs, digits] of [
      [course.anchor.x, pass.x, 3],
      [course.anchor.z, pass.z, 3],
      [Math.sin(course.anchor.bearing - pass.bearing), 0, 5],
      [course.target.x, pass.targetX, 3],
      [course.target.z, pass.targetZ, 3],
      [course.speed, pass.pace, 5],
      [1000 * (course.warn - course.starts), pass.warnMs, -0.5],
      [1000 * (course.strike - course.starts), pass.impactMs, -0.5],
    ] as const)
      expect(ours).toBeCloseTo(theirs, digits);
    // Clear water for the blow, then the next pose for the next breach.
    const next = poses[i + 1];
    const clear = at(-600, -100, 0);
    while (next && battle.snapshot().wave === wave) battle.step(clear, course.resolved ? next : clear);
  }
  expect(battle.snapshot().hull).toBe(100);
});
