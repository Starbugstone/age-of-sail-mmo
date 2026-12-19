// Replay the same helm orders with the workspace TypeScript and the offline PHP reference.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSchedule } from '../wildlife/load-schedule.mjs';

const { HULLS, FIXED_STEP_SEC, LocalShipSimulator, orderAnchor, stepShip } = await loadSchedule('/packages/sailing-model/src/index.ts');
const { settlements } = JSON.parse(readFileSync(new URL('../../shared/data/economy/settlements.json', import.meta.url), 'utf8'));
const hold = { sails: 'furled', rudder: 0 };
const drop = { ...hold, anchor: true, depthM: 20 };
const weigh = { ...hold, anchor: false, depthM: 20 };
const orders = [
  { ticks: 1, rowing: true, sails: 'furled', rudder: 1 },
  { ticks: 125, sails: 'furled', rudder: 1 },
  { ticks: 8, rowing: false, sails: 'furled', rudder: 1 },
  { ticks: 4, rowing: true, sails: 'furled', rudder: 1 },
  { ticks: 150, sails: 'furled', rudder: 1 },
  { ticks: 1800, sails: 'furled', rudder: 0 },
  { ticks: 900, rowing: false, sails: 'furled', rudder: 0 },
  { ticks: 300, sails: 'full', rudder: 0 },
  { ticks: 390, sails: 'full', rudder: -1 },
  { ticks: 240, sails: 'reefed', rudder: 0.4 },
  { ticks: 600, sails: 'furled', rudder: 0 },
  { ticks: 600, sails: 'full', rudder: 0 },
  { ticks: 1, rowing: true, anchor: true, depthM: 80, sails: 'full', rudder: 0 },
  { ticks: 1, anchor: true, depthM: 15, pierDistanceM: 5, sails: 'furled', rudder: 0 },
  { ticks: 95, sails: 'furled', rudder: 0 },
  { ticks: 15, anchor: true, depthM: 40, sails: 'full', rudder: 1 },
  { ticks: 3600, windFromDeg: 310, sails: 'full', rudder: 1 },
  { ticks: 45, windFromDeg: 15, anchor: false, depthM: 40, sails: 'full', rudder: 1 },
  { ticks: 75, windFromDeg: 15, anchor: false, depthM: 40, sails: 'furled', rudder: 0 },
  { ticks: 300, sails: 'reefed', rudder: -1 },
  { ticks: 30, dock: 'torre-grigia', rowing: true, sails: 'full', rudder: 1 },
  { ticks: 60, anchor: true, depthM: 20, sails: 'full', rudder: 1 },
  { ticks: 90, castOff: true, rowing: true, sails: 'furled', rudder: 0 },
  { ticks: 30, dock: 'velastra', sails: 'full', rudder: 1 },
  { ticks: 90, castOff: true, sails: 'furled', rudder: 0 },
  // Leave Velastra on a beam reach and check the swing during and after a helm change.
  { ticks: 900, sails: 'full', rudder: 0 },
  { ticks: 6, sails: 'full', rudder: 0.2 },
  { ticks: 90, sails: 'full', rudder: 1 },
  { ticks: 30, sails: 'full', rudder: 0 },
  { ticks: 90, sails: 'full', rudder: -1 },
  // Drop during the reversal, follow the remaining swing, then settle head to wind.
  { ticks: 1, anchor: true, depthM: 20, sails: 'furled', rudder: 0 },
  { ticks: 30, sails: 'furled', rudder: 0 },
  { ticks: 1800, windFromDeg: 310, sails: 'furled', rudder: 0 },
  // Velastra faces east. The empty coaster reaches its cap on the beam
  // reach and runs short of cable. Sample both sides of the stop.
  { ...hold, ticks: 1, dock: 'velastra' },
  { ticks: 1500, castOff: true, sails: 'full', rudder: 0 },
  { ...drop, ticks: 1 },
  { ...hold, ticks: 70 },
  { ...hold, ticks: 1 },
  { ...hold, ticks: 1 },
  { ...hold, ticks: 1 },
  { ...hold, ticks: 90 },
  { ...weigh, ticks: 119, windFromDeg: 170 },
  { ...hold, ticks: 1, windFromDeg: 170 },
  { ...hold, ticks: 1 },
  // Countermand immediately while still making way, including a release
  // before the loaded trader has finished braking.
  { ...hold, ticks: 1, dock: 'velastra' },
  { ticks: 1500, castOff: true, sails: 'full', rudder: 0 },
  { ...drop, ticks: 1 },
  { ...weigh, ticks: 119 },
  { ...hold, ticks: 1 },
  { ...hold, ticks: 1 },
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
// A brig with two light pairs and one heavy pair, including the crew limit.
const { armamentKg } = await loadSchedule('/apps/ocean-lab/src/atlas/armament.ts');
const battery = ['gun-4-1', 'gun-6-2', 'gun-4-3'];
const brig = 'hero-merchant';
const loaded = armamentKg(battery) / HULLS[brig].cargoCapacityKg;
for (const trial of trials.filter((t) => t.hull === brig && t.loadFraction === 0)) {
  trials.push({ ...trial, battery, loadFraction: loaded });
}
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
    conditions.wind.fromRad = ((order.windFromDeg ?? 0) * Math.PI) / 180;
    if (order.dock || order.castOff) {
      const sim = new LocalShipSimulator(ship);
      if (order.dock) sim.moor(order.dock, settlements.find((p) => p.id === order.dock).berth);
      else sim.castOff();
      ship = sim.authoritative();
    }
    if (order.anchor !== undefined) {
      const sea = { elevationAt: () => -order.depthM, distanceToLanding: () => order.pierDistanceM ?? Infinity };
      ship = orderAnchor(ship, conditions.hull, sea, order.anchor).state;
    }
    for (let tick = 0; tick < order.ticks; tick++) ship = stepShip(ship, order, conditions, FIXED_STEP_SEC);
    const checkpoint = reference[i][j];
    assert.equal(ship.mooredAt ?? null, checkpoint.mooredAt);
    assert.equal(ship.rowing.phase, checkpoint.phase);
    assert.ok(Math.abs(ship.rowing.deployment - checkpoint.deployment) < 1e-9);
    assert.equal(ship.sails, checkpoint.sails);
    assert.equal(ship.anchor?.phase ?? null, checkpoint.anchor?.phase ?? null);
    if (ship.anchor) {
      for (const axis of ['x', 'z']) assert.ok(Math.abs(ship.anchor.point[axis] - checkpoint.anchor.point[axis]) < 1e-8);
      assert.ok(Math.abs(ship.anchor.weighRemainingSec - checkpoint.anchor.weighRemainingSec) < 1e-8);
    }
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
console.log(`Matched PHP on ${trials.length * orders.length} sailing, rowing, anchor and berth checkpoints.`);
