import { readFileSync } from 'node:fs';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { CameraRig } from '../../cameraRig';
import { choreography, cycleTime, fromRig, lair } from './choreography';
import { createKraken } from './index';
import { Battle } from './battle';
import { actionPlayer } from './action';
import { createRecovery, MAX_SHEDS } from './recovery';
import { BRIG, railHeight } from './hull';
import { runoffOpacity } from './runoff';
import { sightingView } from './sighting';
import { waterline } from './wash';

// Replace HTTP only. Babylon still parses the exported animation, atlas and skin.
vi.mock(import('@babylonjs/core/Loading/sceneLoader'), async (original) => {
  const loader = await original();
  return {
    ...loader,
    LoadAssetContainerAsync(path, scene) {
      expect(path).toBe('assets/kraken/kraken.glb');
      const data = readFileSync(new URL('../../../public/assets/kraken/kraken.glb', import.meta.url));
      return loader.LoadAssetContainerAsync(new Uint8Array(data), scene, { pluginExtension: '.glb' });
    },
  };
});

it('anchors off the starboard bow even when the ship starts facing east', () => {
  const pos = { x: -12, z: 21 };
  expect(lair({ pos, headingRad: 0 })).toMatchObject({ x: 10, z: 57 });
  const east = lair({ pos, headingRad: Math.PI / 2 });
  expect(east.x).toBeCloseTo(24);
  expect(east.z).toBeCloseTo(-1);
});

it('keeps the foam where an arm crosses the local wave slope, including a horizontal grazing pass', () => {
  const a = new Vector3(3, 0.5, 6);
  const b = new Vector3(5, 0.5, 6);
  const tilted = new Vector3(-0.5, 1, 0).normalize();
  expect(waterline(a, b, 0, tilted)).toBeCloseTo(0.5);
  expect(waterline(a, b, 0, Vector3.Up())).toBeUndefined();
  expect(waterline(a, b, -1, tilted)).toBeUndefined();
  expect(waterline(a, b, 1, tilted)).toBeUndefined();
  expect(waterline(a, new Vector3(3, -1.5, 6), 0, Vector3.Up())).toBeCloseTo(0.25);
});

it('allows a full windup, loops cleanly and holds the watching pose for reduced motion', () => {
  expect(choreography(cycleTime(10))).toMatchObject({ phase: 'windup', durationSec: 6.5, phaseSec: 0 });
  expect(choreography(cycleTime(16.49)).phase).toBe('windup');
  expect(choreography(cycleTime(16.5)).phase).toBe('strike');
  expect(choreography(cycleTime(84))).toEqual(choreography(0));
  const quiet = Array.from({ length: 56 }, (_, i) => cycleTime(i, true));
  expect(quiet.every((time) => choreography(time).phase === 'idle')).toBe(true);
  expect(Math.max(...quiet) - Math.min(...quiet)).toBeLessThan(0.3);
});

async function rehearsal(engine: NullEngine, battle?: Battle) {
  const scene = new Scene(engine);
  const camera = new FreeCamera('Observer', new Vector3(0, 0, -38), scene);
  const start = { pos: { x: -260000, z: 730000 }, headingRad: 0 };
  const origin = { ...start.pos };
  const sampler = { sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) };
  const effects: string[] = [];
  const onImpact = vi.fn((effect: string, _pace?: number, _strength?: number) => effects.push(effect));
  const kraken = await createKraken(scene, {
    assetBaseUrl: 'assets/',
    quality: 'medium',
    sampler,
    origin,
    start,
    battle,
    onImpact,
  });
  const skin = scene.meshes.filter((m) => m.skeleton);
  const focus = Vector3.Zero();
  const sample = (timeSec: number, reducedMotion = false) => {
    kraken.displace(timeSec, reducedMotion);
    kraken.update({ timeSec, dtSec: 0, camera, focus, reducedMotion });
    return kraken.inspect();
  };
  return { scene, kraken, skin, origin, focus, sample, effects, onImpact };
}

// The rig's local +Y runs along an arm. The centre of its two rows of cups faces -Z.
const suckerFace = new Vector3(0, 0, -1);

it('keeps the skinned suckers under each outstretched arm from breach through the last dive', async () => {
  const engine = new NullEngine();
  try {
    const { kraken, skin, sample } = await rehearsal(engine);
    const cups = skin.find((mesh) => mesh.material?.name === 'Suckers')!;
    const skeleton = cups.skeleton!;
    const joints = cups.getVerticesData(VertexBuffer.MatricesIndicesKind)!;
    const weights = cups.getVerticesData(VertexBuffer.MatricesWeightsKind)!;
    const nodes = new Map(skeleton.bones.map((bone) => [bone.name, bone.getTransformNode()!]));
    const sections = skeleton.bones.map((bone) => ({ node: nodes.get(bone.name)!, offsets: [] as number[] }));
    // Measure the animated vertices assigned predominantly to each bone.
    for (let i = 0; i < weights.length; i++) {
      if (weights[i]! > 0.5) sections[joints[i]!]!.offsets.push(3 * Math.floor(i / 4));
    }

    const seen = new Set<string>();
    for (const t of [3.8, 4.35, 6.75, 7.36, 232 / 24, 12.5, 16.3, 17.4, 17.58, 20.2, 21.3, 23.3, 24.8]) {
      sample(t);
      skeleton.prepare(true);
      const positions = cups.getPositionData(true)!;
      const world = cups.computeWorldMatrix(true);
      for (const { node, offsets } of sections) {
        if (!offsets.length) continue;
        const joint = node.computeWorldMatrix(true).getTranslation();
        const tangent = node.getDirection(Vector3.Up());
        // A curled tip can legitimately expose its underside as it doubles back.
        const arm = node.name.slice(0, -3);
        const shoulder = nodes.get(arm + '.00')!;
        const reach = joint.subtract(shoulder.getAbsolutePosition());
        reach.y = 0;
        if (joint.y < 0.2 || Math.abs(tangent.y) > 0.5 || Vector3.Dot(reach.normalize(), tangent) < 0.3) continue;
        const centre = Vector3.Zero();
        for (const offset of offsets) centre.addInPlace(Vector3.FromArray(positions, offset));
        const radial = Vector3.TransformCoordinates(centre.scale(1 / offsets.length), world).subtract(joint);
        radial.subtractInPlace(tangent.scale(Vector3.Dot(radial, tangent)));
        expect(radial.normalize().y, `${node.name} at ${t}s`).toBeLessThan(0);
        seen.add(arm);
      }
    }
    expect(seen.size).toBe(8);

    // When the tip folds back, the suckers belong on the inside of the bend.
    // A half turn applied uniformly along the arm would invert these hooks.
    for (const [t, arm, first, last] of [
      [1.8, 'Hunter.R', 13, 19],
      [3.2, 'Hunter.R', 13, 19],
      [25.6, 'Guard.R', 11, 15],
    ] as const) {
      sample(t);
      const joint = (i: number) => nodes.get(arm + '.' + String(i).padStart(2, '0'))!;
      joint(last + 1).computeWorldMatrix(true);
      for (let i = first; i <= last; i++) {
        const bend = joint(i + 1)
          .getDirection(Vector3.Up())
          .subtract(joint(i - 1).getDirection(Vector3.Up()));
        const face = joint(i).getDirection(suckerFace);
        expect(Vector3.Dot(face, bend.normalize()), `${arm}.${i} at ${t}s`).toBeGreaterThan(0);
        expect(face.y).toBeLessThan(0.35);
      }
    }
    kraken.dispose();
  } finally {
    engine.dispose();
  }
});

it('gathers and unrolls all eight arms independently without stretching the links', async () => {
  const engine = new NullEngine();
  try {
    const { kraken, skin, sample } = await rehearsal(engine);
    const skeleton = skin[0]!.skeleton!;
    const chain = (name: string) =>
      skeleton.bones
        .filter((b) => b.name.startsWith(name + '.'))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((b) => b.getTransformNode()!);
    const arms = ['Palp', 'Hunter', 'Guard', 'Crest'].flatMap((name) => [chain(name + '.L'), chain(name + '.R')]);
    const point = (index: number) => arms[index]!.at(-1)!.computeWorldMatrix(true).getTranslation();
    sample(3.25);
    expect(point(0).y).toBeGreaterThan(2);
    expect(point(1).y).toBeLessThan(-5);
    sample(19.2);
    expect(point(0).y).toBeLessThan(-5);
    expect(point(1).y).toBeGreaterThan(2);
    const lengths = arms.map(() => [] as number[]);
    const reach = arms.map(() => [] as number[]);
    let stretch = 0;
    for (let t = 3; t < 25; t += 0.25) {
      sample(t);
      arms.forEach((arm, i) => {
        const tip = point(i);
        reach[i]!.push(Vector3.Distance(arm[0]!.getAbsolutePosition(), tip));
        for (let j = 1; j < arm.length; j++) {
          const length = Vector3.Distance(arm[j - 1]!.getAbsolutePosition(), arm[j]!.getAbsolutePosition());
          lengths[i]![j] ??= length;
          stretch = Math.max(stretch, Math.abs(length - lengths[i]![j]!));
        }
      });
    }
    expect(stretch).toBeLessThan(0.001);
    for (const distances of reach) expect(Math.max(...distances) - Math.min(...distances)).toBeGreaterThan(3);
    kraken.dispose();
  } finally {
    engine.dispose();
  }
});

it('calls with the opening jaw and cries once before the strike, never on a seek or a quiet pose', async () => {
  const engine = new NullEngine();
  try {
    const { kraken, effects, sample } = await rehearsal(engine);
    for (const t of [
      2.28, 2.34, 3.7, 3.74, 3.74, 4, 15.1, 15.13, 15.13, 17.4, 17.46, 17.5, 18.6, 18.65, 18.9, 24.36, 24.43,
    ])
      sample(t);
    expect(effects).toEqual([
      'kraken-breach',
      'kraken-call',
      'kraken-screech',
      'kraken-strike',
      'kraken-lift',
      'kraken-dive',
    ]);
    effects.length = 0;
    for (const t of [2, 4, 16, 16.2, 22]) sample(t);
    for (const t of [2.28, 2.34, 3.7, 3.74, 15.1, 15.13, 17.4, 17.46, 18.6, 18.65, 24.36, 24.43]) sample(t, true);
    expect(effects).toEqual([]);
    kraken.dispose();
  } finally {
    engine.dispose();
  }
});

it('loads the shipped rig, moves all eight arms on the game clock and leaves no running animation', async () => {
  const engine = new NullEngine();
  try {
    const { scene, kraken, skin, origin, focus, sample } = await rehearsal(engine);
    expect(skin.map((m) => m.material?.name).sort()).toEqual(['Amber', 'Mantle', 'Suckers']);
    const hide = skin.find((m) => m.material?.name === 'Mantle')!.material as PBRMaterial;
    expect(hide.bumpTexture?.level).toBeGreaterThan(0);
    expect(hide.bumpTexture).not.toBe(hide.metallicTexture);
    for (const mesh of skin) {
      const weights = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind)!;
      const joints = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)!;
      expect(joints.every((j) => Number.isInteger(j) && j >= 0 && j < mesh.skeleton!.bones.length)).toBe(true);
      let maxError = 0;
      for (let i = 0; i < weights.length; i += 4)
        maxError = Math.max(maxError, Math.abs(1 - weights[i]! - weights[i + 1]! - weights[i + 2]! - weights[i + 3]!));
      expect(maxError).toBeLessThan(0.0001);
      expect(mesh.getVerticesData(VertexBuffer.NormalKind)!.every(Number.isFinite)).toBe(true);
      expect(mesh.getVerticesData(VertexBuffer.UVKind)!.every((u) => u >= 0 && u <= 1)).toBe(true);
    }
    const skeleton = skin[0]!.skeleton!;
    const tips = skeleton.bones
      .filter((b) => /^(Palp|Hunter|Guard|Crest)\.[LR]\.10$/.test(b.name))
      .map((b) => b.getTransformNode()!);
    expect(tips).toHaveLength(8);
    const first = sample(0);
    expect(first).toMatchObject({ visible: false, phase: 'emerge', foamSites: 0 });
    expect(first.triangles).toBeLessThan(60000);
    expect(first.bones).toBeLessThan(176);
    const idle = sample(6);
    expect(idle).toMatchObject({ visible: true, phase: 'idle' });
    expect(idle.mantleM).toBeGreaterThan(12);
    expect(idle.foamSites).toBeGreaterThan(6);
    const watch = tips.map((t) => t.computeWorldMatrix(true).getTranslation());
    const warning = sample(16.4);
    expect(warning.strikerM).toBeGreaterThan(22);
    expect(
      tips.every((tip, i) => Vector3.Distance(tip.computeWorldMatrix(true).getTranslation(), watch[i]!) > 0.4),
    ).toBe(true);
    const hit = sample(17.8);
    expect(hit.strikerM).toBeLessThan(-1);
    expect(hit.foamSites).toBeGreaterThan(10);
    expect(sample(18.9).strikerM).toBeGreaterThan(2);
    const slick = sample(26.8);
    expect(slick.visible).toBe(false);
    expect(slick.foamSites).toBeGreaterThan(0);
    expect(sample(27.9)).toMatchObject({ visible: false, foamSites: 0 });
    expect(sample(28)).toEqual(first);
    expect(sample(34)).toEqual(idle);
    const foam = scene.getMeshByName('Kraken wash')!;
    const strokes = foam.subMeshes[0]!.indexCount;
    kraken.setQuality('low');
    sample(16);
    expect(foam.subMeshes[0]!.indexCount).toBeLessThan(strokes);
    expect(sample(17.8, true).phase).toBe('idle');
    // Reduced motion draws only one surface quad at each of the 8 mantle, 16 arm and 7 wrist sites.
    expect(foam.subMeshes[0]!.indexCount).toBe((8 + 16 + 7) * 6);
    origin.x += 567;
    focus.x -= 567;
    expect(sample(6)).toEqual(idle);
    expect(tips[0]!.computeWorldMatrix(true).getTranslation().x).toBeCloseTo(watch[0]!.x - 567);
    focus.x = 1200;
    expect(sample(6)).toMatchObject({ visible: false, foamSites: 0 });
    kraken.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.animationGroups).toHaveLength(0);
    expect(scene.skeletons).toHaveLength(0);
    expect(scene.transformNodes).toHaveLength(0);
  } finally {
    engine.dispose();
  }
});

it('keeps the returning wrist clear of the bowsprit in both sighting views', async () => {
  const engine = new NullEngine();
  try {
    const { scene, kraken, skin, sample } = await rehearsal(engine);
    const rig = new CameraRig(scene, { addEventListener: () => undefined } as unknown as HTMLCanvasElement);
    rig.zoom = 0.11;
    rig.orbitOffset = Math.PI / 36;
    const wrist = skin[0]!
      .skeleton!.bones.filter((bone) => bone.name.startsWith('Hunter.R.'))
      .map((bone) => bone.getTransformNode()!);
    expect(wrist).toHaveLength(22);
    // Both ends of the brig's projecting spar, in the starting ship frame.
    const bow = [new Vector3(0, 5.62, 19.02), new Vector3(0, 6.18, 20.47)];
    for (let frame = 20 * 24; frame <= 22 * 24; frame++) {
      const t = frame / 24;
      sample(t);
      for (const aspect of [16 / 9, 390 / 844]) {
        sightingView(rig, 1 / 24, 0, aspect, t);
        const view = rig.camera.getViewMatrix(true);
        const bearing = (point: Vector3) => {
          const eye = Vector3.TransformCoordinates(point, view);
          return eye.x / eye.z;
        };
        const spar = Math.max(...bow.map(bearing));
        const arm = Math.min(...wrist.map((node) => bearing(node.computeWorldMatrix(true).getTranslation())));
        expect(arm - spar, `at ${t}s, aspect ${aspect}`).toBeGreaterThan(0.01);
      }
    }
    kraken.dispose();
  } finally {
    engine.dispose();
  }
});

it('stages the breach, coiled strike, trailing hook and submerged loop in the exported action', async () => {
  const engine = new NullEngine();
  try {
    const { scene, kraken, skin, sample } = await rehearsal(engine);
    const skeleton = skin[0]!.skeleton!;
    const joint = (name: string) => skeleton.bones.find((bone) => bone.name === name)!.getTransformNode()!;
    const at = (name: string) => joint(name).computeWorldMatrix(true).getTranslation();

    // The searching arm breaks the water before the head. The hood then
    // sweeps towards the ship, covering more than a body width before the crest.
    const scout = sample(1.95);
    expect(scout.visible).toBe(true);
    expect(scout.mantleM).toBeLessThan(-2);
    expect(at('Hunter.R.21').y).toBeGreaterThan(5);
    sample(2.4);
    const breach = at('HoodTip');
    sample(4.2);
    expect(breach.x - at('HoodTip').x).toBeGreaterThan(12);
    expect(breach.z - at('HoodTip').z).toBeGreaterThan(3);

    sample(6);
    const open = joint('Upper.R').position.clone();
    const inhale = joint('Mantle').scaling.x;
    sample(8.05);
    expect(Vector3.Distance(open, joint('Upper.R').position)).toBeGreaterThan(0.5);
    expect(Math.abs(inhale - joint('Mantle').scaling.x)).toBeGreaterThan(0.03);

    // The thin end lands first. The wrist follows through into the water
    // well clear of the stationary hull, then emerges in front of the body.
    expect(sample(17.4).strikerM).toBeGreaterThan(1);
    expect(Math.abs(sample(17.45).strikerM)).toBeLessThan(0.5);
    const strike = at('Hunter.L.21');
    expect(strike.x).toBeGreaterThan(6);
    expect(strike.x).toBeLessThan(11);
    expect(strike.z).toBeGreaterThan(2);
    expect(strike.z).toBeLessThan(7);
    expect(at('Hunter.L.12').y).toBeGreaterThan(0.5);
    expect(sample(17.8).strikerM).toBeLessThan(-5);
    expect(sample(18.9).strikerM).toBeGreaterThan(5);

    sample(23);
    const turn = at('HoodTip');
    const last = sample(25.35);
    expect(last.visible).toBe(true);
    expect(last.mantleM).toBeLessThan(-4);
    expect(at('HoodTip').x - turn.x).toBeGreaterThan(12);
    expect(at('Guard.R.16').y).toBeGreaterThan(1);
    expect(at('Hunter.R.21').y).toBeLessThan(-4);

    // Bypass the wrapping clock to compare the two baked endpoints directly.
    const action = scene.animationGroups[0]!;
    const pose = (frame: number) => {
      action.goToFrame(frame);
      return skeleton.bones.flatMap((bone) => Array.from(bone.getTransformNode()!.computeWorldMatrix(true).asArray()));
    };
    const first = pose(action.from);
    const end = pose(action.to);
    expect(Math.max(...first.map((value, i) => Math.abs(value - end[i]!)))).toBeLessThan(0.0001);
    kraken.dispose();
  } finally {
    engine.dispose();
  }
});

function stationaryBrig() {
  return {
    pos: { x: -260000, z: 730000 },
    headingRad: 0,
    speedMs: 0,
    yawRateRadS: 0,
    sails: 'furled' as const,
    sailFill: 0,
    grounded: false,
  };
}

it('matches a grab’s faster breath to the pass, attenuates it at sea and cancels an interrupted threat', async () => {
  const engine = new NullEngine();
  try {
    const battle = new Battle(stationaryBrig());
    const { kraken, sample, onImpact, focus } = await rehearsal(engine, battle);
    const stage = { ...battle.staging(), kind: 'grab' as const, pace: 1.15 };
    const pose = vi.spyOn(battle, 'staging');
    focus.x = 270;
    for (const second of [15.1, 15.14]) {
      pose.mockReturnValue({ ...stage, second });
      sample(second);
    }
    expect(onImpact).toHaveBeenCalledOnce();
    expect(onImpact).toHaveBeenCalledWith('kraken-snarl', stage.pace, expect.any(Number));
    expect(onImpact.mock.calls[0]![2]).toBeLessThan(0.3);
    for (const second of [17.4, 17.46]) {
      pose.mockReturnValue({ ...stage, second });
      sample(second);
    }
    expect(onImpact).toHaveBeenCalledWith('kraken-strike', stage.pace, onImpact.mock.calls[0]![2]);
    onImpact.mockClear();
    for (const pass of [
      { ...stage, kind: 'dive' as const },
      { ...stage, releasedAt: 14.5 },
      { ...stage, exitFrom: 14.8 },
    ]) {
      for (const second of [15.1, 15.14, 17.4, 17.46, 18.6, 18.66]) {
        pose.mockReturnValue({ ...pass, second });
        sample(second);
      }
    }
    expect(onImpact).not.toHaveBeenCalled();
    pose.mockRestore();
    kraken.dispose();
  } finally {
    engine.dispose();
  }
});

it('turns the submerged rig for the next attack and releases a grab without skipping a pose', async () => {
  const engine = new NullEngine();
  try {
    const ship = stationaryBrig();
    const battle = new Battle(ship);
    const { kraken, sample, skin } = await rehearsal(engine, battle);
    const wrist = skin[0]!.skeleton!.bones.find((bone) => bone.name === 'Hunter.L.21')!.getTransformNode()!;
    const point = () => wrist.computeWorldMatrix(true).getTranslation();
    const first = sample(0);
    for (let i = 0; i < 30 * 28; i++) battle.step(ship, ship);
    const second = sample(battle.time);
    expect(second.visible).toBe(false);
    expect(second.x).not.toBe(first.x);
    expect(second).toMatchObject({ x: battle.anchor.x, z: battle.anchor.z });
    for (let i = 0; i < 30 * 6; i++) battle.step(ship, ship);
    expect(sample(battle.time).visible).toBe(true);
    const stage = battle.staging();
    expect(stage.kind).toBe('grab');
    const pose = vi.spyOn(battle, 'staging');
    const aim = { ...stage.aim, landed: true, struck: false, hit: 0 };
    function at(t: number, releasedAt?: number) {
      pose.mockReturnValue({ ...stage, second: t, releasedAt, aim });
      sample(battle.time);
      return point();
    }
    const original = at(12);
    // Firing into the grab while caught must start at the held pose.
    expect(Vector3.Distance(at(20.3), at(20.3, 20.3))).toBeLessThan(0.001);
    expect(Vector3.Distance(at(20.3), at(20.31, 20.3))).toBeLessThan(0.5);
    // Breaking the grab before contact skips the hook for the entire pass.
    expect(Vector3.Distance(at(21.499, 13), at(21.501, 13))).toBeLessThan(0.15);
    expect(Vector3.Distance(at(12), original)).toBeLessThan(0.001);
    for (const exitAge of [1.549, 1.551]) {
      pose.mockReturnValue({ ...stage, second: 20.82 + exitAge, exitAge, exitFrom: 18.75, aim });
      sample(battle.time);
      const leaving = point();
      expect(Vector3.Distance(leaving, at(20.82 + exitAge, 13))).toBeLessThan(0.04);
    }
    pose.mockRestore();
    kraken.dispose();
  } finally {
    engine.dispose();
  }
});

it(
  'strains at the gunwale until release and withdraws smoothly, including on a winning hit',
  { timeout: 30000, tags: 'slow' },
  async () => {
    const engine = new NullEngine();
    try {
      const battle = new Battle(stationaryBrig());
      const { kraken, sample, skin, origin } = await rehearsal(engine, battle);
      const joint = (name: string) => skin[0]!.skeleton!.bones.find((bone) => bone.name === name)!.getTransformNode()!;
      const tip = joint('Hunter.L.21'),
        free = joint('Hunter.R.21');
      const template = battle.staging();
      const stage = { ...template, kind: 'grab' as const, aim: { ...template.aim, landed: true, struck: true } };
      const { contact, rail } = stage.aim;
      const gunwale = new Vector3(contact.x - origin.x, railHeight(rail.z, BRIG), contact.z - origin.z);
      const arm = Array.from({ length: 16 }, (_, i) => joint('Hunter.L.' + String(i + 6).padStart(2, '0')));
      const eye = joint('Eye.L');
      const head = [joint('Crown'), joint('Mantle')];
      // Close chase camera in the rig's frame, with the five-degree orbit
      // used for the desktop shot. Distinct in 3D can still overlap on screen.
      const position = fromRig(stage.anchor, { x: 55.4, z: -54.1 });
      const camera = new Vector3(position.x - origin.x, 25.2, position.z - origin.z);
      const pose = vi.spyOn(battle, 'staging');
      function at(t: number, until: number, victory = false) {
        const after = victory ? Math.max(0, t - until) : 0;
        pose.mockReturnValue({
          ...stage,
          second: after ? 20.82 + after : t,
          holdFrom: 17.45,
          holdUntil: until,
          exitFrom: after ? until : undefined,
          exitAge: after,
        });
        sample(t);
        return tip.computeWorldMatrix(true).getTranslation();
      }
      at(18.5, 23.35);
      const start = free.computeWorldMatrix(true).getTranslation();
      at(21.3, 23.35);
      expect(Vector3.Distance(start, free.computeWorldMatrix(true).getTranslation())).toBeGreaterThan(1);
      // Measure the elbow's distance from the shoulder-to-wrist line so
      // rolling the whole body cannot pass for flexing the loaded arm.
      const flex = (age: number) => {
        at(17.45 + age * stage.pace, 23.35);
        const shoulder = joint('Hunter.L.00').getAbsolutePosition();
        const elbow = joint('Hunter.L.06').getAbsolutePosition().subtract(shoulder);
        const wrist = joint('Hunter.L.12').getAbsolutePosition().subtract(shoulder);
        wrist.normalize();
        return { distance: Vector3.Cross(elbow, wrist).length(), lift: elbow.y - Vector3.Dot(elbow, wrist) * wrist.y };
      };
      const first = flex(0.72);
      const between = flex(1.7);
      const second = flex(3.25);
      expect(between.distance - Math.max(first.distance, second.distance)).toBeGreaterThan(0.35);
      expect(between.lift - Math.max(first.lift, second.lift)).toBeGreaterThan(0.35);
      // Include a late interruption where the shoulder crosses half a turn,
      // a normal hold and the latest possible release on an enraged pass.
      for (const [until, victory] of [
        [17.55, false],
        [19.1, true],
        [21.2, false],
        [21.58, false],
        [22.08, false],
        [23.35, false],
      ] as const) {
        let prior = at(17.46, until, victory);
        let longestStep = 0,
          highestGrip = -1,
          highestRecovery = -1,
          bodyGap = Infinity,
          sightlineGap = Infinity;
        let hidden = 0;
        for (let i = 1; i <= Math.ceil((Math.max(20.3, until + 1.6) - 17.46) * 60); i++) {
          const t = 17.46 + i / 60;
          const point = at(t, until, victory);
          if (t > 17.7 && t <= until)
            expect(Math.min(...arm.map((node) => Vector3.Distance(node.getAbsolutePosition(), gunwale)))).toBeLessThan(
              1.1,
            );
          longestStep = Math.max(longestStep, Vector3.Distance(prior, point));
          prior = point;
          if (t <= until) {
            for (const node of arm) {
              // The coil itself turns its cups in on the timber.
              const span = Vector3.Distance(node.getAbsolutePosition(), gunwale);
              if (node.getAbsolutePosition().y >= -0.3 && span > 5) {
                highestGrip = Math.max(highestGrip, node.getDirection(suckerFace).y);
              }
            }
            continue;
          }
          const view = eye.computeWorldMatrix(true).getTranslation().subtract(camera).normalize();
          let sight = Infinity;
          for (const node of arm) {
            const p = node.getAbsolutePosition();
            if (p.y > 0 && Math.abs(node.getDirection(Vector3.Up()).y) < 0.71) {
              highestRecovery = Math.max(highestRecovery, node.getDirection(suckerFace).y);
            }
            for (const centre of head) bodyGap = Math.min(bodyGap, Vector3.Distance(p, centre.getAbsolutePosition()));
            if (p.y > 0) sight = Math.min(sight, Vector3.Cross(p.subtract(camera), view).length());
          }
          if (sight < 1.2) hidden++;
          sightlineGap = Math.min(sightlineGap, sight);
        }
        // No joint may take the long way round: 66 m/s at the very tip.
        expect(longestStep).toBeLessThan(1.1);
        expect(highestGrip).toBeLessThan(-0.35);
        expect(highestRecovery).toBeLessThan(0.25);
        expect(bodyGap).toBeGreaterThan(10);
        // Shot free at the first touch, the hook crosses the eye just once.
        if (until < 18) expect(hidden).toBeLessThan(20);
        else expect(sightlineGap).toBeGreaterThan(2.4);
        expect(Number.isFinite(sightlineGap)).toBe(true);
      }
      pose.mockRestore();
      kraken.dispose();
    } finally {
      engine.dispose();
    }
  },
);

it('throws water from the real rising hook at the same place after a seek or a continuous approach', async () => {
  const engine = new NullEngine();
  try {
    const battle = new Battle(stationaryBrig());
    const { kraken, sample, scene, skin } = await rehearsal(engine, battle);
    const template = battle.staging();
    const aim = { ...template.aim, landed: true, struck: true };
    const stage = { ...template, aim, kind: 'grab' as const, holdFrom: 17.46, holdUntil: 22.09, pace: 0.926 };
    const pose = vi.spyOn(battle, 'staging');
    const rain = scene.getMeshByName('Water falling from the Kraken')!;
    const step = (second: number) => {
      pose.mockReturnValue({ ...stage, second });
      sample(second);
      return rain.isEnabled();
    };
    expect(step(21.78)).toBe(true);
    expect(step(21.81)).toBe(true);
    expect(runoffOpacity(stage, 21.78)).toEqual(runoffOpacity(stage, 21.81));
    const dive = { ...stage, kind: 'dive' as const };
    expect(runoffOpacity(dive, 21.81) - runoffOpacity(dive, 21.78)).toBeLessThan(0.05);
    const group = scene.animationGroups[0]!;
    const skeleton = skin[0]!.skeleton!;
    const root = scene.getTransformNodeByName('Kraken')!;
    const act = actionPlayer(skeleton, (t) => group.goToFrame(group.from + ((group.to - group.from) * t) / 28));
    const trace = createRecovery(skeleton, root, act);
    expect(trace({ ...stage, second: 21.81 })).toBeUndefined();
    for (let i = 0; i < 120; i++) trace({ ...stage, second: stage.holdUntil + i / 60 });
    const end = { ...stage, second: stage.holdUntil + 2.4 };
    const continuous = trace(end)!;
    const direct = createRecovery(skeleton, root, act)(end)!;
    expect(direct.sites).toEqual(continuous.sites);
    expect(direct.crossings).toEqual(continuous.crossings);
    expect(direct.sites.length / 8).toBeGreaterThan(12);
    expect(direct.sites.length / 8).toBeLessThanOrEqual(MAX_SHEDS);
    // It lifts straight off the rail. Any wetting comes later in the swing.
    expect(direct.crossings[0]!.time).toBeGreaterThan(stage.holdUntil + 0.55);
    for (let k = 0; k < direct.sites.length; k += 8) {
      expect(direct.sites[k + 1]).toBeGreaterThan(0);
      expect(direct.sites[k + 3]).toBeGreaterThan(stage.holdUntil);
    }
    pose.mockRestore();
    kraken.dispose();
  } finally {
    engine.dispose();
  }
});

it(
  'plays one splash on a winning hit and does not snatch a recovered arm back into the face',
  { timeout: 30000 },
  async () => {
    const engine = new NullEngine();
    try {
      const battle = new Battle(stationaryBrig());
      const { kraken, sample, skin, effects } = await rehearsal(engine, battle);
      const pose = vi.spyOn(battle, 'staging');
      const template = battle.staging();
      const aim = { ...template.aim, landed: true, struck: true };
      const stage = { ...template, aim, kind: 'grab' as const, holdFrom: 17.46, holdUntil: 21.42, exitFrom: 21.42 };
      pose.mockReturnValue({ ...stage, exitFrom: undefined, second: 21.4 });
      sample(21.4);
      for (let i = 0; i < 150; i++) {
        pose.mockReturnValue({ ...stage, exitAge: i / 60, second: 20.82 + i / 60 });
        sample(stage.exitFrom + i / 60);
      }
      expect(effects.filter((sound) => sound === 'kraken-lift')).toHaveLength(1);
      const tip = skin[0]!.skeleton!.bones.find((b) => b.name === 'Hunter.L.21')!.getTransformNode()!;
      const late = { ...stage, holdUntil: 18.7, exitAge: 0.78, second: 21.6 };
      pose.mockReturnValue(late);
      sample(22.2);
      const recovered = tip.computeWorldMatrix(true).getTranslation();
      pose.mockReturnValue({ ...late, holdUntil: undefined, kind: 'slam' });
      sample(22.2);
      expect(Vector3.Distance(recovered, tip.computeWorldMatrix(true).getTranslation())).toBeLessThan(0.5);
      pose.mockRestore();
      kraken.dispose();
    } finally {
      engine.dispose();
    }
  },
);
