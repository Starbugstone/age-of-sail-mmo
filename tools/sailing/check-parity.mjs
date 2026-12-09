// Replay the same helm orders with the workspace TypeScript and the offline PHP reference.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadSchedule } from '../wildlife/load-schedule.mjs';

const { HULLS, FIXED_STEP_SEC, stepShip } = await loadSchedule('/packages/sailing-model/src/index.ts');
const orders = [
  { ticks: 300, sails: 'full', rudder: 0 },
  { ticks: 390, sails: 'full', rudder: -1 },
  { ticks: 240, sails: 'reefed', rudder: 0.4 },
  { ticks: 600, sails: 'furled', rudder: 0 },
];
const trials = Object.keys(HULLS).flatMap((hull) =>
  [0, 0.5, 1].flatMap((loadFraction) =>
    [
      { headingDeg: 120, windMs: 9.26, seaState: 'breeze' },
      { headingDeg: 50, windMs: 15, seaState: 'rough' },
      { headingDeg: 0, windMs: 8, seaState: 'calm' },
    ].map((weather) => ({ hull, loadFraction, ...weather })),
  ),
);
const reference = JSON.parse(
  execFileSync('php', [fileURLToPath(new URL('deep-water.php', import.meta.url))], {
    input: JSON.stringify({ trials, orders }),
    encoding: 'utf8',
  }),
);
for (const [i, trial] of trials.entries()) {
  const conditions = {
    ...trial,
    hull: HULLS[trial.hull],
    wind: { fromRad: 0, speedMs: trial.windMs },
  };
  let ship = {
    headingRad: (trial.headingDeg * Math.PI) / 180,
    pos: { x: 0, z: 0 },
    grounded: false,
    speedMs: 0,
    yawRateRadS: 0,
    sailFill: 0,
    sails: 'full',
  };
  for (const [j, order] of orders.entries()) {
    for (let tick = 0; tick < order.ticks; tick++) ship = stepShip(ship, order, conditions, FIXED_STEP_SEC);
    const actual = {
      ...ship.pos,
      heading: ship.headingRad,
      speed: ship.speedMs,
      yaw: ship.yawRateRadS,
    };
    for (const [key, value] of Object.entries(actual)) {
      const expected = reference[i][j][key];
      assert.ok(Math.abs(value - expected) < 1e-8, JSON.stringify({ trial, order, key, value, expected }));
    }
  }
}
console.log(`Matched PHP on ${trials.length * orders.length} deep-water handling checkpoints.`);
