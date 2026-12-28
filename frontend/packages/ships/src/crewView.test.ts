import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Scene } from '@babylonjs/core/scene';
import type { BoardingParty, QualityPreset, RigState, SkipperLook } from '@aos/contracts';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { castHand, dressCaptain, linear, SLOTS } from './crewCast';
import { CREW_TEXELS } from './crewMaterial';
import { createCrew } from './crewView';
import { fistRest, joint, JOINTS, solvedPoint, type JointName } from './figure';
import { loadShip } from './index';
import wardrobeSpec from './wardrobe.json';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import { ShipLamps } from './shipLamps';
import trader from './specs/three-mast-trader.json';
import { capstanAngle } from './crew';
import { createSweeps, sweepWatch } from './sweeps';
import { readWardrobe } from './wardrobe';

const directory = 'apps/ocean-lab/public/assets/ships/';
const file = readFileSync(directory + 'crew.glb');
const wardrobe = readWardrobe(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
const clothUrl = 'data:image/png;base64,' + readFileSync(directory + 'crew-cloth.png').toString('base64');

const calmRig: RigState = {
  sails: 'full',
  lightsOn: false,
  apparentWindRelRad: 1,
  apparentWindSpeedMs: 9,
  sailFill: 1,
  speedMs: 3,
};

const engines: NullEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.dispose();
});

function fixture(spec: typeof brig | typeof coaster | typeof trader, captainAshore = false) {
  const engine = new NullEngine();
  engines.push(engine);
  const root = new TransformNode('ship', new Scene(engine));
  const watch = sweepWatch(spec.crewStations);
  const crew = createCrew({
    root,
    spec,
    wardrobe,
    clothUrl,
    vesselId: 'test ' + spec.id,
    watch,
    captainAshore,
    lamps: new ShipLamps(root, spec.anchors),
  });
  const flat = { heightAt: () => 0, sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) };
  const sweeps = createSweeps(root, spec.beamM, watch, flat);
  return { root, crew, sweeps };
}

const landing = [-1.8, 1.8, -3.65, 3.65].map((z) => ({ x: 7.5, y: 2.7, z }));
type Scenario = (time: number) => Omit<Partial<RigState>, 'rowing'> & { roll?: number; rowing?: number };
const party =
  (extra: Partial<BoardingParty>, start = 0): Scenario =>
  (time) => ({ sails: 'furled', boarding: { age: time - start, side: 1, beam: 8, defenders: false, ...extra } });
const scenarios: Record<string, Scenario> = {
  'under sail in a seaway': (t) => ({ roll: 0.2 * Math.sin(t), rudder: Math.sin(0.7 * t) }),
  'seen from his own eyes': (t) => ({ captainView: true, roll: 0.35 * Math.sin(t), rudder: Math.sin(0.7 * t) }),
  'at rest': () => ({ sails: 'furled' }),
  hauling: () => ({ haulUntilSec: 1e9 }),
  'working the net to starboard': () => ({ netSide: 1 }),
  'working the net to port': () => ({ netSide: -1 }),
  'mending damage': () => ({ priorDamageFraction: 0.8 }),
  weighing: (t) => ({ sails: 'furled', weighRemainingSec: Math.max(0, 9 - 0.6 * t) }),
  rowing: (t) => ({ sails: 'furled', rowing: Math.min(1, t / 5) }),
  boarding: party({ landing }),
  'repelling boarders': party({ defenders: true }),
  'the raider rushing in': party({ beam: trader.beamM, rush: { bearingRad: 0.5 } }),
  'the raider made fast': (t) => party({ beam: trader.beamM, rush: { bearingRad: -0.9, latchedSec: t } })(t),
};

function play(
  { crew, sweeps }: ReturnType<typeof fixture>,
  scenario: Scenario,
  time: number,
  calm = false,
  lod: 'full' | 'simple' = 'full',
) {
  const { roll = 0, rowing, ...rig } = scenario(time);
  if (rowing !== undefined) sweeps.update({ phase: 'rowing', deployment: rowing }, time, calm);
  const state = { ...calmRig, ...rig };
  crew.update(
    lod,
    time,
    state,
    calm,
    capstanAngle(state.weighRemainingSec, calm),
    roll,
    0.3 * roll,
    rowing ? sweeps.grips : undefined,
  );
}

const point = (crew: ReturnType<typeof createCrew>, man: number, name: JointName, rest?: ArrayLike<number>) =>
  solvedPoint(
    crew.texels,
    man * CREW_TEXELS * 4,
    name,
    rest ?? (wardrobeSpec.pivots as unknown as Record<string, number[]>)[name]!,
  );
const gap = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe.each([brig, coaster, trader])('the watch aboard $id', (spec) => {
  it('stands above the captain’s planks, clear of the wheel or tiller', () => {
    const { helmEye } = fixture(spec).crew;
    const at = spec.crewStations.find((station) => station.job === 'captain')!;
    expect(helmEye.x).toBe(at.x);
    expect(helmEye.y - at.y).toBeCloseTo(1.62);
    expect(helmEye.z - at.z).toBeCloseTo(0.018);
    if (spec !== coaster) {
      const { hub, rim } = wardrobeSpec.helm;
      expect(helmEye.y - at.y).toBeGreaterThan(hub[1]! + rim);
      expect(at.z + hub[2]! - helmEye.z).toBeGreaterThan(0.28);
    }
  });

  it.each([
    ['full', false],
    ['full', true],
    ['simple', true],
  ] as const)('hides only the captain’s head at once on %s, reduced motion %s', (lod, calm) => {
    const ship = fixture(spec);
    const { crew } = ship;
    const captain = crew.hands.length - 1;
    const steer = (captainView: boolean, frame: number) =>
      play(ship, () => ({ captainView, rudder: 0.6 }), calm ? 1 + frame / 60 : 1, calm, lod);
    steer(false, 0);
    const before = crew.texels.slice();
    expect(gap(point(crew, captain, 'head'), point(crew, captain, 'neck'))).toBeGreaterThan(0.05);
    steer(true, 1);
    // The collar hangs on the neck, so that keeps its size. His head goes down into it.
    const neck = point(crew, captain, 'neck');
    expect(gap(point(crew, captain, 'neck', [0.05, 1.43, -0.004]), neck)).toBeGreaterThan(0.04);
    for (const name of ['head', 'queue'] as const)
      expect(gap(point(crew, captain, name, [0, 1.75, 0.15]), neck)).toBeLessThan(0.01);
    const row = captain * CREW_TEXELS * 4;
    expect(crew.texels.slice(0, row)).toEqual(before.slice(0, row));
    for (const side of ['L', 'R'] as const) {
      const name = `hand${side}` as const;
      const fist = fistRest(side);
      expect(gap(point(crew, captain, name, fist), solvedPoint(before, row, name, fist))).toBeLessThan(1e-5);
    }
    steer(false, 2);
    expect(crew.texels).toEqual(before);
  });

  // The player's own ship has a wheel. A tiller man walks with his bar.
  it.skipIf(spec === coaster)('keeps his neck under his own eyes, and lets him sway for others', () => {
    const ship = fixture(spec);
    const { crew } = ship;
    const captain = crew.hands.length - 1;
    const { x, z } = crew.helmEye;
    const furthest = (captainView: boolean) => {
      let off = 0;
      for (const roll of [-0.35, -0.18, 0, 0.18, 0.35])
        for (const rudder of [-1, 0, 0.5, 1])
          for (const time of [1, 40, 95]) {
            play(ship, () => ({ captainView, roll, rudder }), time);
            const neck = point(crew, captain, 'neck');
            off = Math.max(off, Math.hypot(neck.x - x, neck.z - z));
          }
      return off;
    };
    expect(furthest(true)).toBeLessThan(0.045);
    expect(furthest(false)).toBeGreaterThan(0.06);
  });

  it.each(Object.keys(scenarios))(
    'keeps hands on their work and limbs whole while %s',
    (name) => {
      const ship = fixture(spec);
      const { crew } = ship;
      let held = 0,
        settled = '';
      for (let frame = 0; frame < 240; frame++) {
        const time = frame / 20;
        play(ship, scenarios[name]!, time);
        if (frame === 180) settled = crew.inspect().activities.join();
        for (const [man, hand] of crew.hands.entries()) {
          const { size } = hand.outfit;
          const { shown } = hand;
          const check = (sound: boolean, what: string) => {
            if (!sound) throw Error(`${hand.station.job} ${hand.activity}: ${what} at ${time.toFixed(2)} s`);
          };
          const bone = (from: { x: number; y: number; z: number }, to: typeof from, length: number, what: string) =>
            check(Math.abs(gap(from, to) - size * length) < 5e-4, `${what} stretches`);
          for (const [side, h] of [
            ['L', shown.left],
            ['R', shown.right],
          ] as const) {
            const elbow = point(crew, man, `fore${side}`),
              wrist = point(crew, man, `hand${side}`);
            bone(point(crew, man, `upper${side}`), elbow, wardrobeSpec.limbs.upper, 'upper arm');
            bone(elbow, wrist, wardrobeSpec.limbs.fore, 'forearm');
            if (h.hold < 0.999) continue;
            held++;
            const miss = gap(point(crew, man, `hand${side}`, fistRest(side)), h);
            check(miss < 0.035, `hand ${side} misses its grip by ${miss.toFixed(3)} m`);
          }
          for (const [side, foot] of [
            ['L', shown.feet.port],
            ['R', shown.feet.starboard],
          ] as const) {
            const knee = point(crew, man, `shin${side}`),
              ankle = point(crew, man, `foot${side}`);
            bone(point(crew, man, `thigh${side}`), knee, wardrobeSpec.limbs.thigh, 'thigh');
            bone(knee, ankle, wardrobeSpec.limbs.shin, 'shin');
            // The leg reaches the sole it was given, so nobody hovers or sinks.
            check(Math.hypot(ankle.x - foot.x, ankle.z - foot.z) < 0.17, `foot ${side} leaves its plank`);
            const height = ankle.y - foot.y;
            check(height > 0.05 && height < 0.2, `ankle ${side} stands ${height.toFixed(3)} m up`);
          }
          // Heads stay over bodies: no necks bent past a man's range.
          check(Math.abs(shown.head.yaw - 0.9 * (shown.hips.yaw + shown.back.yaw)) < 1.4, 'neck twists');
          check(Math.abs(shown.head.pitch) < 0.8, 'neck bends');
        }
      }
      for (const value of crew.texels) if (!Number.isFinite(value)) throw Error('A joint is not a number');
      expect(settled).not.toBe('');
      // The captain at least has the helm in both hands, but for a raid that he points out.
      expect(held).toBeGreaterThan(230);
    },
    30_000,
  );

  it('keeps joints moving smoothly from frame to frame, also through a change of work', () => {
    const ship = fixture(spec);
    const { crew } = ship;
    const change: Scenario = (t) => (t < 4 ? {} : t < 8 ? { haulUntilSec: 8 } : { priorDamageFraction: 0.8 });
    let before: { x: number; y: number; z: number }[] = [];
    const jumps: string[] = [];
    for (let frame = 0; frame < 720; frame++) {
      play(ship, change, frame / 60);
      const now = crew.hands.flatMap((_, man) =>
        (['head', 'handL', 'handR', 'footL', 'footR'] as const).map((name) => point(crew, man, name)),
      );
      // A mallet blow is the quickest thing on deck, at under seven metres a second.
      now.forEach((p, i) => before[i] && gap(p, before[i]) > 0.115 && jumps.push(`${i} at ${frame / 60}`));
      before = now;
    }
    expect(jumps).toEqual([]);
  }, 30_000);

  it('repeats a moment exactly, and holds every man still under reduced motion', () => {
    const first = fixture(spec),
      again = fixture(spec);
    for (let t = 0; t <= 6; t += 0.25) play(first, scenarios.hauling!, t);
    for (let t = 0; t <= 6; t += 0.25) play(again, scenarios.hauling!, t);
    expect(again.crew.texels).toEqual(first.crew.texels);
    play(first, scenarios['at rest']!, 20, true);
    const still = first.crew.texels.slice();
    play(first, scenarios['at rest']!, 31.7, true);
    expect(first.crew.texels).toEqual(still);
    expect(new Set(first.crew.inspect().activities)).toEqual(new Set(['idle']));
  });
});

async function afloat(quality: QualityPreset) {
  const engine = new NullEngine();
  engines.push(engine);
  const scene = new Scene(engine);
  const ship = await loadShip(scene, {
    id: brig.id,
    quality,
    resolveAssetUrl(url) {
      const type = url.endsWith('.glb') ? 'model/gltf-binary' : 'image/png';
      return `data:${type};base64,${readFileSync(directory + basename(url)).toString('base64')}`;
    },
  });
  return { scene, ship };
}

it('shows the helm on Low only while looking through the captain’s eyes', async () => {
  const { scene, ship } = await afloat('low');
  const { x, y, z } = ship.helmEye;
  const camera = new FreeCamera('Helm', new Vector3(x, y, z), scene);
  const ctx = { camera, focus: Vector3.Zero(), dtSec: 1 / 60, timeSec: 1 };
  const band = (captainView: boolean) => {
    ship.updateRig(ctx, { ...calmRig, captainView });
    return ship.inspectCrew().lod;
  };
  expect(band(false)).toBe('hidden');
  expect(band(true)).toBe('simple');
  expect(band(false)).toBe('hidden');
  ship.setQuality('medium');
  expect(band(true)).toBe('full');
  ship.dispose();
});

it('tells a tap on his own ship from one on the sea past her, level and heeled', async () => {
  const { scene, ship } = await afloat('high');
  const { x, y, z } = ship.helmEye;
  for (const rollRad of [0, 0.25])
    for (const headingRad of [0, 2]) {
      ship.applyPose({ pos: { x: 40, z: -25 }, headingRad, heaveM: 0.6, pitchRad: 0.03, rollRad });
      scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
      const world = ship.root.computeWorldMatrix(true);
      // In the axes of the ship: bearing from the bow to starboard, and down from her deck.
      const blocks = (bearing: number, down: number) => {
        const way = new Vector3(
          Math.sin(bearing) * Math.cos(down),
          -Math.sin(down),
          Math.cos(bearing) * Math.cos(down),
        );
        // His eyes stand before the middle of his head, on the side he looks.
        const eye = new Vector3(x + 0.14 * Math.sin(bearing), y, z + 0.14 * Math.cos(bearing));
        const from = Vector3.TransformCoordinates(eye, world);
        return new Ray(from, Vector3.TransformNormal(way, world)).intersectsMesh(ship.drawnHull()!, true).hit;
      };
      expect(blocks(0.2, 0.3)).toBe(true); // the waist
      expect(blocks(Math.PI / 2, 0.7)).toBe(true); // the planks beside him
      expect(blocks(1.3, 0.05)).toBe(false); // over the rail, between two stays
      expect(blocks(Math.PI, 0.05)).toBe(true); // the raised stern behind him
      expect(blocks(Math.PI, -0.3)).toBe(false); // the sky over it
    }
  ship.dispose();
});

it('poses a distant watch in 24ths of a second, and at once after a cut or a jump of the clock', () => {
  const ship = fixture(brig);
  const { crew } = ship;
  const moved = (time: number, lod: 'full' | 'simple') => {
    const before = crew.texels.slice();
    play(ship, scenarios['under sail in a seaway']!, time, false, lod);
    return crew.texels.some((v, i) => v !== before[i]);
  };
  moved(10, 'full');
  expect(moved(10.01, 'simple')).toBe(true);
  expect(moved(10.03, 'simple')).toBe(false);
  expect(moved(10.06, 'simple')).toBe(true);
  expect(moved(10.07, 'full')).toBe(true);
  expect(moved(3, 'simple')).toBe(true);
});

it('works nobody again in reduced motion until something changes', () => {
  const sent = vi.spyOn(RawTexture.prototype, 'update');
  const poses = (ship: ReturnType<typeof fixture>, time: number, rig: Partial<RigState> = {}) => {
    sent.mockClear();
    play(ship, () => rig as ReturnType<Scenario>, time, true);
    return sent.mock.calls.length;
  };
  const ship = fixture(brig);
  expect(poses(ship, 1)).toBe(1);
  expect(poses(ship, 1.1)).toBe(0);
  expect(poses(ship, 9, { sails: 'furled' })).toBe(0);
  const changes: Partial<RigState>[] = [
    { rudder: 0.4 },
    { rudder: 0.4, apparentWindRelRad: 1.4 },
    { netSide: 1 },
    { netSide: -1 },
    { skipper: look },
    {},
  ];
  changes.forEach((rig, i) => {
    expect(poses(ship, 10 + i, rig)).toBe(1);
    expect(poses(ship, 10.5 + i, rig)).toBe(0);
    const fresh = fixture(brig);
    poses(fresh, 10.5 + i, rig);
    // A stowed line has no thickness, wherever its nodes were left.
    const drawn = ({ crew }: typeof ship) => {
      const lines = 4 * CREW_TEXELS * (crew.hands.length + 1);
      const rope = crew.hands.map((h) => (h.line.radius ? h.line.nodes : null));
      return [crew.texels.slice(0, lines), rope];
    };
    expect(drawn(ship)).toEqual(drawn(fresh));
  });
  // A gust too small to see may wait, but slow changes still add up.
  let moved = 0;
  for (let i = 0; i < 100; i++) moved += poses(ship, 20 + i / 60, { apparentWindRelRad: 1 + i / 1000 });
  expect(moved).toBeGreaterThan(3);
  expect(moved).toBeLessThan(20);
  sent.mockRestore();
});

it('poses a distant watch no more often in reduced motion', () => {
  const sent = vi.spyOn(RawTexture.prototype, 'update');
  const ship = fixture(brig);
  for (let i = 0; i < 60; i++) play(ship, scenarios['under sail in a seaway']!, 10 + i / 60, true, 'simple');
  expect(sent.mock.calls.length).toBeLessThanOrEqual(25);
  sent.mockRestore();
});

it('swings the caulking mallet clear of the arm that holds the iron', () => {
  const ship = fixture(brig);
  const man = ship.crew.hands.findIndex((h) => h.station.job === 'rail');
  let nearest = Infinity;
  for (let frame = 0; frame < 200; frame++) {
    play(ship, scenarios['mending damage']!, frame / 20);
    if (frame < 40) continue;
    const { right } = ship.crew.hands[man]!.shown;
    const head = { x: right.x + 0.235 * right.ux, y: right.y + 0.235 * right.uy, z: right.z + 0.235 * right.uz };
    const elbow = point(ship.crew, man, 'foreL'),
      wrist = point(ship.crew, man, 'handL');
    for (let i = 0; i <= 8; i++) {
      const along = (k: 'x' | 'y' | 'z') => elbow[k] + ((wrist[k] - elbow[k]) * i) / 8;
      nearest = Math.min(nearest, gap(head, { x: along('x'), y: along('y'), z: along('z') }));
    }
  }
  // Half the mallet's face and half a sleeve.
  expect(nearest).toBeGreaterThan(0.09);
});

it('sends the hands to the rail, over it and back to their stations', () => {
  const ship = fixture(trader);
  const count = () => ship.crew.inspect().activities.filter((a) => a === 'boarding').length;
  play(ship, scenarios['the raider rushing in']!, 2.5);
  expect(count()).toBeGreaterThanOrEqual(3);
  play(ship, scenarios['repelling boarders']!, 3);
  expect(count()).toBe(4);
  play(ship, scenarios['at rest']!, 60);
  expect(count()).toBe(0);
  expect(ship.crew.inspect().count).toBe(trader.crewStations.length);
  for (const { station, shown } of ship.crew.hands) {
    // Work at the rail keeps clear of the parked sweeps.
    if (station.job === 'rail') expect(Math.abs(station.x) - Math.abs(shown.root.x)).toBeLessThan(0.5);
    else expect(shown.root.x).toBeCloseTo(station.x);
    expect(shown.root.z).toBeCloseTo(station.z);
  }
});

const look: SkipperLook = {
  coat: '#b57837',
  sash: '#3493ac',
  skin: '#57322c',
  hair: '#d3cec1',
  hat: false,
  beard: true,
  queue: false,
  female: false,
};

it('dyes the captain in linear light and cuts the hat, beard and queue independently', () => {
  const ship = fixture(brig);
  const { crew } = ship;
  const captain = crew.hands.length - 1;
  const dye = (slot: string) => {
    const at = 4 * (captain * CREW_TEXELS + 3 * JOINTS.length + SLOTS.indexOf(slot));
    return Array.from(crew.texels.slice(at, at + 3), (v) => v * wardrobeSpec.white);
  };
  const near = crew.meshes[0]!;
  const house = () => near.getTotalIndices();
  play(ship, () => ({}), 1);
  const dressed = house();
  play(ship, () => ({ skipper: { ...look, hat: true, queue: true } }), 1.1);
  expect(house()).toBe(dressed);
  for (const part of ['coat', 'sash', 'skin', 'hair'] as const)
    linear(look[part]).forEach((v, i) => expect(dye(part)[i]).toBeCloseTo(v, 5));
  const cuts = [
    { ...look, hat: true, queue: true, beard: false },
    { ...look, hat: false, queue: true },
    { ...look, hat: true, queue: false },
  ].map((skipper, i) => {
    play(ship, () => ({ skipper }), 1.2 + i / 10);
    return house();
  });
  for (const count of cuts) expect(count).toBeLessThan(dressed);
  expect(new Set(cuts).size).toBe(3);
  play(ship, () => ({}), 2);
  expect(house()).toBe(dressed);
  expect(dressCaptain({ ...look, female: true }).parts).toContain('bobbed');
});

it('draws the whole watch in one mesh a camera band, with a soft shade under the near one', () => {
  for (const spec of [brig, coaster, trader]) {
    const ship = fixture(spec);
    const [near, far, shade] = ship.crew.meshes;
    expect(near!.getTotalIndices()).toBe(0);
    play(ship, () => ({}), 1);
    expect([near, far, shade].map((m) => m!.isEnabled())).toEqual([true, false, true]);
    play(ship, () => ({}), 1.1, false, 'simple');
    expect([near, far, shade].map((m) => m!.isEnabled())).toEqual([false, true, false]);
    const men = spec.crewStations.length;
    // The old watch drew 7 196 triangles a deckhand and 11 894 for the captain and wheel, 832 and 2 154 far off.
    expect(near!.getTotalIndices() / 3).toBeLessThan((men - 1) * 7196 + 11894);
    expect(far!.getTotalIndices() / 3).toBeLessThan((men - 1) * 960 + 2154);
    const rows = near!.getVerticesData('crewDress')!;
    let last = 0;
    for (let i = 2; i < rows.length; i += 4) last = Math.max(last, rows[i]!);
    expect(last).toBe(2 * men - 1);
    expect(near!.getVertexBuffer(VertexBuffer.PositionKind)!.byteStride).toBe(28);
  }
});

it('leaves wheel and tiller standing when the captain is ashore', () => {
  for (const spec of [brig, coaster]) {
    const aboard = fixture(spec),
      ashore = fixture(spec, true);
    play(aboard, () => ({}), 1);
    play(ashore, () => ({}), 1);
    expect(aboard.crew.inspect().activities).toContain('helm');
    expect(ashore.crew.inspect().activities).toEqual(aboard.crew.inspect().activities.filter((a) => a !== 'helm'));
    const helm = ashore.crew.hands.length;
    const joints = new Set<number>();
    const skin = ashore.crew.meshes[0]!.getVerticesData('crewSkin')!,
      dress = ashore.crew.meshes[0]!.getVerticesData('crewDress')!;
    for (let i = 0; i < dress.length; i += 4) if (dress[i + 2] === helm) joints.add(skin[i]!);
    expect(joints).toEqual(new Set([joint('post'), joint(spec === coaster ? 'tiller' : 'wheel')]));
  }
});

it('musters men who differ in build, dress and headgear, and the same men every time', () => {
  for (const seed of [0.1, 0.37, 0.52, 0.93]) {
    const men = Array.from({ length: 7 }, (_, i) => castHand(seed, i));
    expect(men).toEqual(Array.from({ length: 7 }, (_, i) => castHand(seed, i)));
    expect(new Set(men.map((m) => m.parts.join())).size).toBeGreaterThanOrEqual(6);
    expect(new Set(men.map((m) => m.dyes.shirt)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(men.map((m) => m.dyes.skin)).size).toBeGreaterThanOrEqual(3);
    expect(Math.max(...men.map((m) => m.size)) - Math.min(...men.map((m) => m.size))).toBeGreaterThan(0.03);
    for (const { parts } of men) for (const part of parts) expect(wardrobe.has(part), part).toBe(true);
  }
});
