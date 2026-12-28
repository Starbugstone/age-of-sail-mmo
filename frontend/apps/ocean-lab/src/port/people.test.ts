import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import type { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator';
import { extractMinAndMax } from '@babylonjs/core/Maths/math.functions';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chin, figureRig } from './figureRig';
import { districtFor } from './district';
import { placeMeetings } from './meetings';
import { merchants, stops, validPortPosition } from './paths';
import { createPeople } from './people';
import { PortCamera } from './portCamera';
import { displayed, dressOf, stallholders, townsfolk, townsperson, type Dress } from './townsfolk';

describe('quayside figures', () => {
  let scene: Scene;
  beforeEach(() => {
    scene = new Scene(new NullEngine());
  });
  afterEach(() => scene.getEngine().dispose());

  const outfits: [string, Dress][] = [
    ...[...townsfolk, ...Object.values(stallholders)].map((dress): [string, Dress] => [
      `outfit ${dress.variant}`,
      dress,
    ]),
    ...(['sunni', 'greek'] as const).flatMap((faith) =>
      townsfolk.map((_, i): [string, Dress] => [`${faith} outfit ${i}`, dressOf(i, faith)]),
    ),
  ];
  it.each(outfits)('builds %s with valid faces, indices and joint weights', (name, outfit) => {
    const rig = figureRig(scene, outfit.build);
    const data = townsperson(outfit, rig);
    const p = data.positions!,
      n = data.normals!,
      weights = data.matricesWeights!,
      joints = data.matricesIndices!;
    const count = p.length / 3;
    expect(n).toHaveLength(p.length);
    expect(data.colors).toHaveLength(count * 4);
    expect(weights).toHaveLength(count * 4);
    expect(joints).toHaveLength(count * 4);
    expect(data.indices!.length % 3).toBe(0);
    expect(Array.from(data.indices!).every((i) => Number.isInteger(i) && i >= 0 && i < count)).toBe(true);
    expect(Array.from(joints).every((i) => Number.isInteger(i) && i >= 0 && i < rig.skeleton.bones.length)).toBe(true);
    expect([p, n, data.colors!, weights].every((values) => Array.from(values).every(Number.isFinite))).toBe(true);
    let minY = Infinity,
      maxY = -Infinity,
      maxWidth = 0,
      error = 0;
    for (let i = 0; i < count; i++) {
      minY = Math.min(minY, p[3 * i + 1]!);
      maxY = Math.max(maxY, p[3 * i + 1]!);
      maxWidth = Math.max(maxWidth, Math.abs(p[3 * i]!));
      const total = weights[4 * i]! + weights[4 * i + 1]!;
      error = Math.max(error, Math.abs(1 - total));
    }
    expect(error).toBeLessThan(1e-6);
    expect(Math.min(...weights)).toBeGreaterThanOrEqual(0);
    expect(minY).toBeCloseTo(0);
    expect(maxY).toBeGreaterThan(chin + 0.23);
    // A turban or a veil stands a little higher than a hat; a jar or a basket rides on top of it.
    expect(maxY).toBeLessThan(chin + (outfit.load ? 0.75 : outfit.hat === 'turban' ? 0.36 : 0.3));
    expect(maxWidth * 2).toBeGreaterThan(0.46);
    expect(maxWidth * 2).toBeLessThan(outfit.skirt || outfit.load ? 1 : 0.72);
    if (name === 'outfit 0') {
      const second = townsperson({ ...outfit }, rig);
      expect(second.positions).toEqual(p);
      expect(second.colors).toEqual(data.colors);
    }
  });

  it('dresses a town for its shore, keeps each outfit once and leaves a Latin port as it was', () => {
    const hats = (faith: Parameters<typeof dressOf>[1]) => townsfolk.map((_, i) => dressOf(i, faith).hat);
    expect(hats('sunni').filter((hat) => ['turban', 'fez', 'veil'].includes(hat))).toHaveLength(townsfolk.length);
    expect(hats('greek')).toContain('fez');
    expect(townsfolk.every((dress, i) => dressOf(i, 'latin') === dress)).toBe(true);
    expect(dressOf(3, 'sunni')).toBe(dressOf(3, 'sunni'));
    expect(dressOf(0, 'latin', 'wine')).toBe(stallholders.wine);
    expect([displayed('wine'), displayed('marble'), displayed(undefined)]).toEqual([true, false, false]);
  });

  it('reuses packed outfits after disembarking again with an independent rig', () => {
    const resident = townsfolk[1]!;
    const former = figureRig(scene, resident.build);
    const outfit = townsperson(resident, former);
    expect(outfit.indices).toBeInstanceOf(Uint16Array);
    expect(outfit.positions).toBeInstanceOf(Float32Array);
    expect(outfit.uvs).toHaveLength((outfit.positions!.length / 3) * 2);
    expect(outfit.uvs!.every(Number.isFinite)).toBe(true);
    outfit.applyToMesh(new Mesh('merchant', scene));
    scene.dispose();
    const fresh = new Scene(scene.getEngine());
    const rig = figureRig(fresh, resident.build);
    expect(rig.skeleton).not.toBe(former.skeleton);
    const next = townsperson(resident, rig);
    expect(next).toBe(outfit);
    const mesh = new Mesh('merchant', fresh);
    next.applyToMesh(mesh);
    mesh.skeleton = rig.skeleton;
    expect(mesh.getTotalVertices()).toBe(outfit.positions!.length / 3);
    expect(mesh.getTotalIndices()).toBe(outfit.indices!.length);
  });

  it('plants the sole in world space during stance and clears the paving in swing', () => {
    const rig = figureRig(scene, 1);
    const mesh = new Mesh('walker', scene);
    mesh.skeleton = rig.skeleton;
    const stride = 1.12;
    let highest = 0;
    for (let i = 0; i <= 100; i++) {
      const distance = (stride * i) / 100;
      rig.stroll(distance);
      rig.skeleton.prepare(true);
      const matrices = rig.skeleton.getTransformMatrices(mesh);
      for (const { foot, s } of rig.limbs) {
        const matrix = Matrix.FromArray(matrices, foot.getIndex() * 16);
        const phase = (i + (s < 0 ? 50 : 0)) % 100;
        for (const z of [-0.084, 0.184]) {
          const sole = Vector3.TransformCoordinates(new Vector3(s * 0.094, 0, z), matrix);
          expect(sole.y).toBeGreaterThan(-1e-5);
          highest = Math.max(highest, sole.y);
          if (phase <= 50) {
            expect(sole.y).toBeCloseTo(0, 5);
            expect(sole.z + distance).toBeCloseTo(z + distance + stride * (0.25 - phase / 100), 5);
          }
        }
      }
    }
    expect(highest).toBeGreaterThan(0.09);
    expect(highest).toBeLessThan(0.16);
    let lowestPalm = Infinity,
      highestPalm = 0;
    for (const t of [0, 1.5, 4]) {
      rig.stand(t, 1, { attention: 1, yaw: 0.55, pitch: -0.08, offer: t === 1.5 ? 0.9 : 0 });
      rig.skeleton.prepare(true);
      const matrices = rig.skeleton.getTransformMatrices(mesh);
      const wrist = rig.limbs[1]!.wrist;
      const palm = Vector3.TransformCoordinates(
        new Vector3(0.24, 0.79, 0),
        Matrix.FromArray(matrices, wrist.getIndex() * 16),
      );
      lowestPalm = Math.min(lowestPalm, palm.y);
      highestPalm = Math.max(highestPalm, palm.y);
      expect(palm.z).toBeLessThan(0.55);
      for (const { foot, s } of rig.limbs) {
        const m = Matrix.FromArray(matrices, foot.getIndex() * 16);
        expect(Vector3.TransformCoordinates(new Vector3(s * 0.094, 0, 0.18), m).y).toBeCloseTo(0, 5);
      }
    }
    expect(highestPalm - lowestPalm).toBeGreaterThan(0.23);
    expect(highestPalm).toBeLessThan(chin);
  });

  async function street(clock?: () => number) {
    const cast: Mesh[] = [];
    const shadows = {
      addShadowCaster: (mesh: Mesh) => cast.push(mesh),
      removeShadowCaster: (mesh: Mesh) => cast.splice(cast.indexOf(mesh), 1),
    } as unknown as ShadowGenerator;
    const update = await createPeople(scene, shadows, 4, clock, 'gn-3164603');
    return { cast, update, origin: { x: 0, z: 0 } };
  }

  it('adds and releases a patron and a notice board without taking the town’s material with them', async () => {
    const { cast, update, origin } = await street();
    const counts = () => [scene.meshes.length, scene.skeletons.length, scene.materials.length, cast.length];
    const before = counts();
    const [person, board] = placeMeetings(
      districtFor('gn-3164603'),
      [
        { from: 'work', key: 'work:one', mark: 'return', who: 'Vidal', id: 'vidal', title: 'Letters' },
        { from: 'work', key: 'work:board', mark: 'offer', who: 'Notice board', id: 'board', title: 'Work' },
      ],
      [],
    );
    const patron = update.waiting(person!);
    const notice = update.waiting(board!);
    update(origin, undefined, 0.1, false);
    expect(patron.mesh.material).toBe(cast[0]!.material);
    expect(patron.mesh.skeleton).toBeTruthy();
    expect(notice.mesh.skeleton).toBeFalsy();
    expect(notice.mesh.getTotalVertices()).toBeGreaterThan(100);
    patron.dispose();
    notice.dispose();
    update(origin, undefined, 0.1, false);
    expect(counts()).toEqual(before);
  });

  function visitor(mesh: Mesh, angle: number, distance = 1.5) {
    return {
      x: mesh.position.x + distance * Math.sin(mesh.rotation.y + angle),
      z: mesh.position.z + distance * Math.cos(mesh.rotation.y + angle),
    };
  }

  function facing(mesh: Mesh, name = 'Head') {
    const rig = mesh.skeleton!;
    rig.prepare(true);
    const matrix = Matrix.FromArray(rig.getTransformMatrices(mesh), 16 * rig.getBoneIndexByName(name));
    const direction = Vector3.TransformNormal(new Vector3(0, 0, 1), matrix);
    return Math.atan2(direction.x, direction.z);
  }

  it('matches a late visitor to the same moving pedestrians at the same server time', async () => {
    let now = 1797163200000;
    const a = await street(() => now),
      b = await street(() => now);
    a.update(a.origin, undefined, 0, false);
    const start = a.cast[merchants.length]!.position.clone();
    now += 2300;
    a.update(a.origin, undefined, 0.2, false);
    b.update(b.origin, undefined, 0, false);
    expect(a.cast[merchants.length]!.position).not.toEqual(start);
    expect(a.cast.map((p) => p.position.asArray())).toEqual(b.cast.map((p) => p.position.asArray()));
  });
  it('hides only the passing walker and contact at the eye, then restores both in stride', async () => {
    const { cast, update, origin } = await street();
    const { camera } = new PortCamera(scene, { clientWidth: 1600, clientHeight: 900 });
    const walker = cast[merchants.length]!;
    const feet = scene.getMeshByName('Pedestrian • contact')!;
    update(origin, undefined, 0, false);
    const start = walker.position.clone();
    camera.position.set(start.x + 1.5, 1.62, start.z);
    update(origin, undefined, 0.65, false);
    expect(walker.isVisible).toBe(true);
    update(origin, undefined, 0.85, false);
    expect(walker.position.x).toBeCloseTo(camera.position.x);
    expect(walker.isVisible).toBe(false);
    expect(cast.every((mesh) => mesh === walker || mesh.isVisible)).toBe(true);
    expect(feet.isVisible).toBe(false);
    expect(walker.visibility).toBe(1);
    // At 85 cm on the way out, wait for a wider gap before restoring the walker.
    update(origin, undefined, 0.85, false);
    expect(walker.isVisible).toBe(false);
    update(origin, undefined, 0.65, false);
    expect(walker.position.x).toBeCloseTo(start.x + 3);
    expect(walker.isVisible && feet.isVisible).toBe(true);
    expect(feet.position.x).toBe(walker.position.x);
  });

  it('keeps all nine promenades walkable and the tavern approach clear through both turns', async () => {
    const { cast, update, origin } = await street();
    const walkers = cast.slice(merchants.length);
    const starts = walkers.map(() => Vector3.Zero());
    const travel = walkers.map(() => 0);
    const tavern = stops.find((stop) => stop.id === 'tavern')!;
    for (let frame = 0; frame <= 600; frame++) {
      update(origin, undefined, 0.1, false);
      walkers.forEach(({ position }, i) => {
        expect(validPortPosition(position)).toBe(true);
        expect(Math.abs(position.x - tavern.x) > 3 || position.z < tavern.z - 6).toBe(true);
        if (!frame) starts[i]!.copyFrom(position);
        travel[i] = Math.max(travel[i]!, Vector3.Distance(position, starts[i]!));
      });
    }
    expect(Math.min(...travel)).toBeGreaterThan(4);
  });

  it.each([-1, 1])('eases the face and shoulders towards a visitor on side %i', async (side) => {
    const { cast, update, origin } = await street();
    const clerk = cast[0]!;
    const target = visitor(clerk, side * 0.85);
    update(origin, undefined, 0, false);
    const start = facing(clerk);
    update(target, undefined, 1 / 60, false);
    expect((facing(clerk) - start) * side).toBeGreaterThan(0);
    expect(Math.abs(facing(clerk) - start)).toBeLessThan(0.13);
    for (let frame = 0; frame < 60; frame++) update(target, undefined, 1 / 60, false);
    expect(facing(clerk)).toBeCloseTo(side * 0.85, 1);
    expect(facing(clerk, 'Spine') * side).toBeGreaterThan(0.1);
    expect(facing(clerk, 'Spine') * side).toBeLessThan(0.3);
    let previous = facing(clerk);
    for (let frame = 1; frame <= 120; frame++) {
      update(visitor(clerk, side * (0.85 + frame * 0.03)), undefined, 1 / 60, false);
      const current = facing(clerk);
      expect(Math.abs(current - previous)).toBeLessThan(0.06);
      if (frame === 80) expect(Math.abs(current)).toBeLessThan(0.4);
      previous = current;
    }
  });

  it('rests in an empty street and offers once per visit, even when the captain lingers or circles', async () => {
    const { cast, update, origin } = await street();
    const clerk = cast[0]!;
    const rig = clerk.skeleton!;
    const elbow = rig.bones[rig.getBoneIndexByName('Elbow R')]!;
    let raised = false;
    let offers = 0;
    function stay(position: typeof origin, frames: number) {
      for (let i = 0; i < frames; i++) {
        update(position, undefined, 0.05, false);
        const lifting = elbow.getRotation().x < -0.95;
        if (lifting && !raised) offers++;
        raised = lifting;
      }
    }
    const market = stops[0]!;
    stay(origin, 160);
    stay(visitor(clerk, Math.PI), 60);
    expect(offers).toBe(0);
    stay(market, 15);
    expect(raised).toBe(true);
    stay(market, 240);
    expect(raised).toBe(false);
    expect(facing(clerk)).toBeCloseTo(Math.atan2(0.74, 0.34) - 0.58, 1);
    stay(visitor(clerk, -Math.PI), 60);
    stay(market, 50);
    stay(origin, 10);
    stay(market, 50);
    expect(offers).toBe(1);
    stay(origin, 60);
    stay(market, 50);
    expect(offers).toBe(2);
  });

  it('plants heel and toe through both turns of the first promenade', async () => {
    const { cast, update, origin } = await street();
    const walker = cast[merchants.length]!;
    const skeleton = walker.skeleton!;
    const feet = [-1, 1].map((s) => ({
      index: skeleton.getBoneIndexByName(s < 0 ? 'Foot L' : 'Foot R'),
      x: s * 0.094 * townsfolk[merchants.length]!.build,
      planted: [] as Vector3[],
    }));
    let previous = 0;
    for (const start of [20, 45.3]) {
      const headings: number[] = [];
      for (let frame = 0; frame <= 180; frame++) {
        const t = start + frame / 60;
        update(origin, undefined, t - previous, false);
        previous = t;
        const world = walker.computeWorldMatrix(true);
        skeleton.prepare(true);
        const matrices = skeleton.getTransformMatrices(walker);
        headings.push(walker.rotation.y);
        expect(walker.position.z).toBe(3);
        expect(walker.position.x).toBeGreaterThanOrEqual(-27);
        expect(walker.position.x).toBeLessThanOrEqual(-3);
        for (const foot of feet) {
          const matrix = Matrix.FromArray(matrices, foot.index * 16).multiply(world);
          const sole = [-0.084, 0.184].map((z) => Vector3.TransformCoordinates(new Vector3(foot.x, 0, z), matrix));
          expect(sole.every((point) => point.y > -1e-6)).toBe(true);
          if (sole.some((point) => point.y > 1e-6)) foot.planted = [];
          else if (!frame || !foot.planted.length) foot.planted = sole;
          else sole.forEach((point, i) => expect(Vector3.Distance(point, foot.planted[i]!)).toBeLessThan(0.0001));
        }
        expect(feet.some((foot) => foot.planted.length)).toBe(true);
      }
      expect(headings.at(-1)! - headings[0]!).toBeCloseTo(Math.PI);
      expect(headings.slice(1).every((a, i) => Math.abs(a - headings[i]!) < 0.07)).toBe(true);
    }
  });

  it('keeps animated strides, pivots and greetings inside stable local culling bounds', async () => {
    const { cast, update, origin } = await street();
    const bounds = cast.map((mesh) => mesh.getBoundingInfo());
    function checkBounds(mesh: Mesh, i: number) {
      mesh.skeleton!.prepare(true);
      const info = mesh.getBoundingInfo();
      expect(info).toBe(bounds[i]);
      const { minimum, maximum } = extractMinAndMax(mesh.getPositionData(true)!, 0, mesh.getTotalVertices());
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(minimum[axis]).toBeGreaterThanOrEqual(info.minimum[axis]);
        expect(maximum[axis]).toBeLessThanOrEqual(info.maximum[axis]);
      }
    }
    let previous = 0;
    for (const t of [0, 0.3, 1.5, 20.7, 21.2, 21.5, 21.8, 22.1, 22.6]) {
      update(origin, undefined, t - previous, false);
      previous = t;
      cast.forEach(checkBounds);
    }
    for (const angle of [-1.14, 1.14]) {
      for (const [i, clerk] of cast.slice(0, merchants.length).entries()) {
        update(origin, undefined, 2, false);
        const target = visitor(clerk, angle);
        for (let frame = 0; frame < 9; frame++) update(target, undefined, 0.1, false);
        checkBounds(clerk, i);
      }
    }
  });

  it('retains the service positions, one skinned shadow caster per person and a still reduced-motion pose', async () => {
    const { cast, update, origin } = await street();
    update(origin, undefined, 0, true);
    expect(cast).toHaveLength(merchants.length + 9);
    expect(
      cast.every(
        (mesh) => mesh.skeleton && mesh.numBoneInfluencers === 2 && mesh.receiveShadows && mesh.subMeshes.length === 1,
      ),
    ).toBe(true);
    merchants.forEach(({ x, z }, i) => expect(cast[i]!.position.asArray()).toEqual([x, 0, z]));
    const sample = () =>
      cast.flatMap((mesh) => {
        mesh.skeleton!.prepare(true);
        return [...mesh.position.asArray(), mesh.rotation.y, ...mesh.skeleton!.getTransformMatrices(mesh)];
      });
    const still = sample();
    const rig = new PortCamera(scene, { clientWidth: 1600, clientHeight: 900 });
    rig.adjust(2.7 - rig.zoom);
    const walker = cast[merchants.length]!;
    const player = { x: walker.position.x, z: walker.position.z + 2.7 };
    rig.follow(player, null, 0, true);
    update(player, undefined, 0, true);
    expect(walker.isVisible).toBe(false);
    rig.orbit(170, 0);
    rig.follow(player, null, 0, true);
    update(player, undefined, 0, true);
    expect(walker.isVisible).toBe(true);
    expect(sample()).toEqual(still);
    update(stops[0]!, undefined, 5, true);
    expect(sample()).toEqual(still);
    update(origin, undefined, 0.5, false);
    expect(sample()).not.toEqual(still);
  });
});
