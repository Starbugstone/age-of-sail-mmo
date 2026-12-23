import { readFileSync } from 'node:fs';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { FIXED_STEP_SEC } from '@aos/sailing-model';
import type { ShipMotionState } from '@aos/contracts';
import tuning from '@shared/data/pve/kraken.json';
import parity from '@shared/data/pve/kraken-strike-parity.json';
import type { Stage } from './action';
import { StrikeAim } from './aim';
import { Battle, strikePoint, type Attack } from './battle';
import { IMPACT_SEC, PLUNGE_SEC, type Breach } from './choreography';
import { edgeBearing } from './cue';
import { BRIG, fromHull, halfBreadth, hullGap, nearRail, openWater, railHeight, toHull, type Ship } from './hull';
import { createKraken, type Kraken } from './index';
import { surgeCrest } from './surge';

vi.mock(import('@babylonjs/core/Loading/sceneLoader'), async (original) => {
  const loader = await original();
  return {
    ...loader,
    LoadAssetContainerAsync(_path, scene) {
      const data = readFileSync(new URL('../../../public/assets/kraken/kraken.glb', import.meta.url));
      return loader.LoadAssetContainerAsync(new Uint8Array(data), scene, { pluginExtension: '.glb' });
    },
  };
});

const rest: ShipMotionState = {
  pos: { x: 0, z: 0 },
  headingRad: 0,
  sails: 'furled',
  sailFill: 0,
  speedMs: 0,
  yawRateRadS: 0,
  grounded: false,
};
const template: Stage = new Battle(rest).staging();
const engine = new NullEngine();
let scene: Scene;
let kraken: Kraken;
let stage: Stage = template;
let camera: FreeCamera;

beforeAll(async () => {
  scene = new Scene(engine);
  camera = new FreeCamera('Observer', new Vector3(0, 0, -38), scene);
  kraken = await createKraken(scene, {
    assetBaseUrl: 'assets/',
    quality: 'medium',
    origin: { x: 0, z: 0 },
    start: rest,
    battle: { staging: () => stage },
    sampler: { sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) },
  });
});
afterAll(() => {
  kraken.dispose();
  engine.dispose();
});

/** Play one pass at a ship, with the same aim that the fight steps. */
function rehearse(kind: Attack, anchor: Breach, sail: (t: number) => Ship, holds = false) {
  const aim = new StrikeAim();
  const target = strikePoint(anchor, kind);
  const strike = kind === 'dive' ? PLUNGE_SEC : IMPACT_SEC;
  let t = 10;
  return (until: number) => {
    for (; t < until; t += FIXED_STEP_SEC) {
      const held = holds && t >= strike && t < strike + tuning.gripSec;
      aim.step(FIXED_STEP_SEC, { anchor, target, kind, left: strike - t, harmless: false, held }, sail(t));
    }
    stage = {
      ...template,
      anchor,
      kind,
      second: t,
      waterSec: t,
      aim: aim.read(),
      holdFrom: holds && t >= strike ? strike : undefined,
      holdUntil: holds && t >= strike ? strike + tuning.gripSec : undefined,
    };
    kraken.displace(t, false);
    kraken.update({ timeSec: t, dtSec: 0, camera, focus: Vector3.Zero(), reducedMotion: false });
    const joints = scene.skeletons[0]!.bones.map((b) => {
      const p = b.getTransformNode()!.computeWorldMatrix(true).getTranslation();
      return { name: b.name, x: p.x, y: p.y, z: p.z };
    });
    return {
      aim: aim.read(),
      arm: joints.filter((j) => j.name.startsWith('Hunter.L.')),
      rest: joints.filter((j) => !j.name.startsWith('Hunter.L.')),
    };
  };
}
const from = (bearing: number, reach = 42): Breach => ({
  x: reach * Math.sin(bearing),
  z: reach * Math.cos(bearing),
  bearing,
});
const still = () => rest;
type Point = { x: number; y: number; z: number };
const railGap = ({ aim }: { aim: Stage['aim'] }, p: Point) =>
  Math.hypot(p.x - aim.contact.x, p.y - railHeight(aim.rail.z, BRIG), p.z - aim.contact.z);
/** Below the rail and inside the planking. */
const inTimber = (p: Point) => p.y < railHeight(toHull(rest, p).z, BRIG) - 0.6 && hullGap(rest, p, BRIG) === 0;
const sides = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);

it.each(['slam', 'grab'] as const)('lands a %s on the near rail from every side of the ship', (kind) => {
  for (const bearing of sides) {
    const play = rehearse(kind, from(bearing), still, kind === 'grab');
    // Nothing but the striking arm may come near her on the way in or out.
    for (const t of [16.4, 16.9, 17.2]) {
      for (const p of play(t).rest) if (p.y > -4) expect(hullGap(rest, p, BRIG), p.name).toBeGreaterThan(1.5);
    }
    const hit = play(IMPACT_SEC + 0.05);
    const label = kind + ' ' + bearing.toFixed(2);
    expect(hit.aim.struck, label).toBe(true);
    expect(Math.min(...hit.arm.map((p) => railGap(hit, p))), label).toBeLessThan(1.1);
    expect(hit.arm.filter(inTimber), label).toHaveLength(0);
    expect(kraken.inspect().hullM, label).toBeLessThan(0.3);
    // On the side that faces the creature.
    expect(hit.aim.contact.x * Math.sin(bearing) + hit.aim.contact.z * Math.cos(bearing), label).toBeGreaterThan(3);
    for (const t of [17.8, 18.5, 19.2]) {
      for (const p of play(t).rest) if (p.y > -4) expect(hullGap(rest, p, BRIG), p.name).toBeGreaterThan(1.5);
    }
  }
});

it('keeps a loaded coil around the gunwale for the whole hold, then lets go', () => {
  for (const bearing of sides) {
    const play = rehearse('grab', from(bearing), still, true);
    for (const t of [18, 19, 20.4, 21.6, 22.3]) {
      const held = play(t);
      const label = bearing.toFixed(2) + ' at ' + t;
      const coil = held.arm.filter((p) => railGap(held, p) < 4.2);
      expect(coil.length, label).toBeGreaterThanOrEqual(6);
      expect(Math.min(...coil.map((p) => railGap(held, p))), label).toBeLessThan(1.1);
      expect(held.arm.filter(inTimber), label).toHaveLength(0);
      for (const p of held.rest) if (p.y > -4) expect(hullGap(rest, p, BRIG), p.name).toBeGreaterThan(1.5);
    }
    const loose = play(IMPACT_SEC + tuning.gripSec + 1.4);
    for (const p of loose.arm) if (p.y > -1.5) expect(hullGap(rest, p, BRIG)).toBeGreaterThan(4);
  }
});

it('turns the hold with a ship that pivots under the hook', () => {
  const turning = (t: number): Ship => ({ pos: rest.pos, headingRad: 0.16 * Math.max(0, t - IMPACT_SEC) });
  const play = rehearse('grab', from(1.2), turning, true);
  const rail = play(IMPACT_SEC + 0.1).aim.rail;
  const held = play(21);
  expect(held.aim.rail).toEqual(rail);
  const ship = turning(21);
  const at = fromHull(ship, rail);
  expect(Math.hypot(held.aim.contact.x - at.x, held.aim.contact.z - at.z)).toBeLessThan(0.05);
  expect(Math.min(...held.arm.map((p) => railGap(held, p)))).toBeLessThan(1.1);
});

it('meets the rail of a ship under way and falls in open water when she has sailed clear', () => {
  const anchor = from(1.3);
  // Under way when the blow lands, still inside the threatened circle.
  const slow = (t: number): Ship => ({ pos: { x: 0, z: 1.6 * (t - 14) }, headingRad: 0 });
  const hit = rehearse('slam', anchor, slow)(IMPACT_SEC + 0.05);
  expect(hit.aim.struck).toBe(true);
  expect(Math.min(...hit.arm.map((p) => railGap(hit, p)))).toBeLessThan(1.3);
  const quick = (t: number): Ship => ({ pos: { x: 0, z: -6 * (t - 13) }, headingRad: Math.PI });
  const play = rehearse('slam', anchor, quick);
  for (const t of [16.8, 17.1, 17.3, IMPACT_SEC, 17.7, 18.3]) {
    const miss = play(t);
    expect(miss.aim.hit).toBeLessThan(0.01);
    for (const p of [...miss.arm, ...miss.rest])
      if (p.y > -4) expect(hullGap(quick(t), p, BRIG), p.name + ' at ' + t).toBeGreaterThan(3);
  }
  // It really does come down, in the sea.
  expect(
    Math.min(
      ...play(17.75)
        .arm.slice(16)
        .map((p) => p.y),
    ),
  ).toBeLessThan(0);
});

it('draws the two warnings apart: a slam towers over the rail, a grab reaches out low', () => {
  const slam = rehearse('slam', from(0.6), still)(16.1).arm.at(-1)!;
  const grab = rehearse('grab', from(0.6), still)(16.1).arm;
  expect(slam.y).toBeGreaterThan(17);
  expect(Math.max(...grab.map((p) => p.y))).toBeLessThan(12);
});

it('measures the brig from her own planking and moves a near miss into clear water', () => {
  expect(halfBreadth(0, BRIG)).toBeCloseTo(4.15, 1);
  expect(halfBreadth(15, BRIG)).toBeLessThan(0.1);
  expect(railHeight(9, BRIG)).toBeGreaterThan(railHeight(0, BRIG));
  const ship = { pos: { x: 100, z: -40 }, headingRad: 0.7 };
  const p = { x: 112, z: -31 };
  const back = fromHull(ship, toHull(ship, p));
  expect(Math.hypot(back.x - p.x, back.z - p.z)).toBeLessThan(1e-9);
  expect(hullGap(ship, ship.pos, BRIG)).toBe(0);
  const rail = nearRail(ship, p, BRIG);
  expect(Math.abs(rail.x)).toBeCloseTo(halfBreadth(rail.z, BRIG));
  const near = { x: 101, z: -38 };
  expect(hullGap(ship, openWater(ship, near, BRIG), BRIG)).toBeGreaterThanOrEqual(4);
  expect(openWater(ship, { x: 150, z: 0 }, BRIG)).toEqual({ x: 150, z: 0 });
});

it('brings the crest of a dive to her side as the damage lands', () => {
  for (const reach of [22, 42, 58, 71]) {
    expect(surgeCrest(PLUNGE_SEC - 4, reach)).toBeUndefined();
    const early = surgeCrest(PLUNGE_SEC - 2, reach)!;
    const met = surgeCrest(PLUNGE_SEC, reach)!;
    expect(early.radius).toBeLessThan(reach - 4);
    expect(early.amplitude).toBeGreaterThan(0.5);
    expect(Math.abs(reach - met.radius)).toBeLessThan(BRIG.beamM / 2);
    expect(met.amplitude).toBeGreaterThan(1.2);
    expect(surgeCrest(PLUNGE_SEC + 1.6, reach)!.radius).toBeGreaterThan(reach);
  }
});

it('strikes the water that the server commits', () => {
  expect(parity.passes.map((p) => p.kind)).toEqual(expect.arrayContaining(['slam', 'grab', 'dive']));
  for (const p of parity.passes) {
    const kind = p.kind as Attack;
    const at = strikePoint({ x: p.x, z: p.z, bearing: p.bearing }, kind);
    expect(Math.hypot(at.x - p.targetX, at.z - p.targetZ)).toBeLessThan(0.002);
    expect(p.radiusM).toBe(tuning.attacks[kind].radiusM);
    expect(p.damage).toBe(tuning.attacks[kind].damage);
    const impact = (kind === 'dive' ? PLUNGE_SEC : IMPACT_SEC) / p.pace;
    expect(Math.abs(p.impactMs / 1000 - impact)).toBeLessThan(0.002);
    expect(p.impactMs - p.warnMs).toBe(1000 * tuning.attacks[kind].warningSec);
    // He rises where the arm can close the gap that the rules leave.
    expect(Math.hypot(p.x - p.ship.x, p.z - p.ship.z)).toBeCloseTo(42, 2);
    expect(Math.hypot(at.x - p.ship.x, at.z - p.ship.z)).toBeLessThan(p.radiusM);
  }
});

it('points to a threat outside the view and keeps quiet about one inside it', () => {
  const fov = 0.86;
  expect(edgeBearing(new Vector3(3, -2, 60), fov, 1280, 720)).toBeUndefined();
  const right = edgeBearing(new Vector3(90, 0, 40), fov, 1280, 720)!;
  expect(right.x).toBeGreaterThan(1100);
  expect(right.x).toBeLessThan(1280);
  expect(right.angle).toBeCloseTo(Math.PI / 2, 1);
  // Behind the camera, still on its own side and clear of the helm.
  const behind = edgeBearing(new Vector3(-20, -8, -30), fov, 390, 844)!;
  expect(behind.x).toBeGreaterThan(20);
  expect(behind.x).toBeLessThan(120);
  expect(behind.y).toBeLessThan(844 - 220);
});
