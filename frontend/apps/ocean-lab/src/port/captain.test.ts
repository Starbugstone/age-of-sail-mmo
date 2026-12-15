import { readFileSync } from 'node:fs';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { starterLook, wardrobe } from './appearance';
import { createCaptain } from './captain';
import { swatch } from './finish';

// Replace the HTTP transport only. Babylon still parses the binary, skeleton and colours.
vi.mock(import('@babylonjs/core/Loading/sceneLoader'), async (original) => {
  const loader = await original();
  return {
    ...loader,
    LoadAssetContainerAsync(_path, scene) {
      const bytes = readFileSync(new URL('../../public/assets/captain.glb', import.meta.url));
      return loader.LoadAssetContainerAsync(new Uint8Array(bytes), scene, { pluginExtension: '.glb' });
    },
  };
});

it('blinks both eyes with only the lid skin and lash line, and opens immediately for reduced motion', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const captain = await createCaptain(scene);
    const lids = scene.meshes.filter((mesh) => mesh.morphTargetManager);
    expect(lids.map((mesh) => mesh.material?.name).sort()).toEqual(['Captain Eye', 'Captain Skin']);
    const targets = lids.map((mesh) => {
      const manager = mesh.morphTargetManager!;
      expect(manager.numTargets).toBe(1);
      expect(manager.numInfluencers).toBe(1);
      if (!manager.isUsingTextureForTargets) {
        expect(mesh.isVerticesDataPresent('position0')).toBe(true);
        expect(mesh.isVerticesDataPresent('normal0')).toBe(true);
      }
      const target = manager.getTargetByName('Blink')!;
      const open = mesh.getVerticesData(VertexBuffer.PositionKind)!;
      const closed = target.getPositions()!;
      expect(mesh.getTotalVertices()).toBeLessThan(1000);
      for (const side of [-1, 1]) {
        let descent = 0;
        for (let i = 0; i < open.length; i += 3) {
          if (open[i]! * side > 0) descent = Math.max(descent, open[i + 1]! - closed[i + 1]!);
        }
        expect(descent).toBeGreaterThan(0.006);
        expect(descent).toBeLessThan(0.008);
      }
      return target;
    });
    const weights = () => targets.map((target) => target.influence);
    expect(weights()).toEqual([0, 0]);
    captain.update(2.5, 0, false);
    expect(weights()).toEqual([1, 1]);
    captain.update(0.01, 0, true);
    expect(weights()).toEqual([0, 0]);
    captain.update(3.69, 1.5, true);
    expect(weights()).toEqual([0, 0]);
  } finally {
    engine.dispose();
  }
});

it('keeps cloth on the bind pose and confines the fitting light to the captain', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const sun = new DirectionalLight('sun or moon', Vector3.Down(), scene);
    const pier = new Mesh('pier', scene);
    sun.excludedMeshes.push(pier);
    const cloth = swatch(scene, 'twill');
    const captain = await createCaptain(scene);
    const people = captain.root.getChildMeshes();
    const material = (name: string) => scene.getMaterialByName('Captain ' + name) as StandardMaterial;
    expect(material('Coat').diffuseTexture).toBe(cloth);
    expect(material('Sash').diffuseTexture).toBe(cloth);
    expect(material('Skin').diffuseTexture).toBe(swatch(scene, 'grain'));
    expect(material('Gold').diffuseTexture).toBeNull();
    for (const mesh of people) {
      if (!(mesh.material as StandardMaterial | null)?.diffuseTexture) continue;
      const uv = mesh.getVerticesData(VertexBuffer.UVKind)!;
      expect(uv).toHaveLength(mesh.getTotalVertices() * 2);
      expect(uv.every(Number.isFinite)).toBe(true);
    }
    captain.illuminate(true, 1);
    captain.illuminate(true, 0);
    expect(people.every((mesh) => !sun.canAffectMesh(mesh))).toBe(true);
    captain.illuminate(false, 0);
    expect(sun.excludedMeshes).toHaveLength(1);
    expect(sun.excludedMeshes[0]).toBe(pier);
    expect(people.every((mesh) => sun.canAffectMesh(mesh))).toBe(true);
  } finally {
    engine.dispose();
  }
});

// Use Babylon's own skinning on the sampled vertices, without reskinning
// the whole jacket, belts and shafts of the boots hundreds of times.
function skinnedSample(source: AbstractMesh, offsets: number[]) {
  const sample = new Mesh('Stride sample', source.getScene());
  sample.skeleton = source.skeleton;
  for (const kind of [VertexBuffer.PositionKind, VertexBuffer.MatricesIndicesKind, VertexBuffer.MatricesWeightsKind]) {
    const data = source.getVerticesData(kind)!;
    const width = kind === VertexBuffer.PositionKind ? 3 : 4;
    const subset = new Float32Array(offsets.length * width);
    offsets.forEach((offset, i) => {
      const start = (offset / 3) * width;
      subset.set(data.slice(start, start + width), i * width);
    });
    sample.setVerticesData(kind, subset, false, width);
  }
  return sample;
}

it.each([
  { speed: 1.5, step: 0.74, strike: 0.5, release: 0.54, clearance: 0.05, female: false },
  { speed: 1.5, step: 0.74, strike: 0.5, release: 0.54, clearance: 0.05, female: true },
  { speed: 4.6, step: 1.56, strike: 0.155, release: 0.24, clearance: 0.17, female: false },
  { speed: 4.8, step: 1.56, strike: 0.155, release: 0.24, clearance: 0.18, female: false },
])(
  'plants both boots and clears the quay at $speed m/s (female=$female)',
  async ({ speed, step, strike, release, clearance, female }) => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const captain = await createCaptain(scene);
      captain.dress({ ...starterLook, female });
      // The heels and the curved outsoles are in separate primitives. Skin both
      // from the shipped model so a floating toe cannot pass as a planted ankle.
      const boots = scene.meshes
        .filter((mesh) => ['Captain Boot', 'Captain Hide'].includes(mesh.material?.name ?? ''))
        .map((mesh) => {
          const positions = mesh.getVerticesData(VertexBuffer.PositionKind)!;
          const offsets = [];
          for (let i = 0; i < positions.length; i += 3) if (positions[i + 1]! <= 0.025) offsets.push(i);
          const sole = skinnedSample(mesh, offsets);
          return { mesh, sole, bind: sole.getVerticesData(VertexBuffer.PositionKind)! };
        });
      const point = new Vector3();
      const frames = 200;
      const dt = step / speed;
      captain.update(5.5 * dt, speed, true); // Settle into the gait half a step before left midstance.
      for (let frame = 0; frame <= 2 * frames; frame++) {
        const progress = frame / frames - 0.5;
        captain.root.position.z = progress * step;
        if (frame) captain.update(dt / frames, speed, true);
        scene.skeletons[0]!.prepare(true);
        const feet = [0, 1].map((mid) => ({ mid, low: Infinity, heel: Infinity, slip: 0 }));
        for (const { mesh, sole, bind } of boots) {
          const posed = sole.getPositionData(true)!;
          const world = mesh.computeWorldMatrix(true);
          for (let i = 0; i < bind.length; i += 3) {
            const foot = feet[bind[i]! < 0 ? 0 : 1]!;
            Vector3.TransformCoordinatesFromFloatsToRef(posed[i]!, posed[i + 1]!, posed[i + 2]!, world, point);
            foot.low = Math.min(foot.low, point.y);
            if (bind[i + 2]! < -0.07) foot.heel = Math.min(foot.heel, point.y);
            if (point.y > 0.003) continue; // Only the contact patch stays fixed during roll.
            const slip = Math.hypot(Math.abs(point.x) - Math.abs(bind[i]!), point.z - bind[i + 2]! - foot.mid * step);
            foot.slip = Math.max(foot.slip, slip);
          }
        }
        for (const foot of feet) {
          const phase = progress - foot.mid;
          expect(foot.low).toBeGreaterThan(-0.001);
          if (phase >= -strike - 1e-6 && phase <= release + 1e-6) {
            expect(foot.low).toBeLessThan(0.003);
            expect(foot.slip).toBeLessThan(0.005);
            if (Math.abs(phase - release) < 1e-6) expect(foot.heel - foot.low).toBeGreaterThan(0.009);
          }
          if (Math.abs(phase) === 1) expect(foot.low).toBeGreaterThan(clearance);
        }
      }
    } finally {
      engine.dispose();
    }
  },
);

it('loads the shipped skinned captain with independent wardrobe parts and a bounded stride', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const captain = await createCaptain(scene);
    expect(scene.meshes.every((mesh) => !mesh.isPickable && !mesh.hasVertexAlpha)).toBe(true);
    captain.illuminate(true, 0);
    expect(scene.meshes.every((mesh) => !mesh.receiveShadows)).toBe(true);
    captain.illuminate(false, 0);
    expect(scene.meshes.every((mesh) => mesh.receiveShadows)).toBe(true);
    const rig = scene.skeletons[0]!;
    expect(rig.bones).toHaveLength(27);
    const weighted = new Set<number>();
    let error = 0;
    for (const mesh of scene.meshes) {
      if (!mesh.getTotalVertices()) continue;
      const weights = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind)!;
      const indices = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)!;
      // An all-white colour layer leaves the captain without irises, even if Blender
      // shows them correctly. Inspect every imported primitive, not just slot zero.
      const paint = mesh.getVerticesData(VertexBuffer.ColorKind)!;
      expect(paint.length).toBeGreaterThanOrEqual(3 * mesh.getTotalVertices());
      expect(paint.every((channel) => channel >= 0 && channel <= 1)).toBe(true);
      expect(
        paint.some((channel) => channel < 0.95),
        mesh.name,
      ).toBe(true);
      if (mesh.material?.name === 'Captain Linen') expect(paint.some((channel) => channel < 0.02)).toBe(true);
      expect(weights).toHaveLength(4 * mesh.getTotalVertices());
      for (let i = 0; i < weights.length; i += 4) {
        let total = 0;
        for (let j = i; j < i + 4; j++) {
          if (weights[j]! > 0) weighted.add(indices[j]!);
          total += weights[j]!;
        }
        error = Math.max(error, Math.abs(total - 1));
      }
    }
    expect(error).toBeLessThan(1e-5);
    expect(weighted).toEqual(new Set(rig.bones.map((_, i) => i)));
    const parts = ['Tricorne', 'Beard', 'Queue'].map((name) =>
      scene.meshes.filter((mesh) => mesh.name.split('_')[0] === name),
    );
    expect(parts.every((group) => group.length > 0)).toBe(true);
    for (const hat of [true, false]) {
      for (const beard of [true, false]) {
        for (const queue of [true, false]) {
          captain.dress({ ...starterLook, hat, beard, queue, skin: 'Umber' });
          parts.forEach((group, i) => {
            for (const mesh of group) expect(mesh.isEnabled()).toBe([hat, beard, queue][i]);
          });
        }
      }
    }
    const skin = scene.getMaterialByName('Captain Skin') as StandardMaterial;
    expect(skin.diffuseColor.toHexString().toLowerCase()).toBe(wardrobe.skin.Umber);
    const head = scene.getNodeByName('Head')!;
    const hips = rig.bones.find((bone) => bone.name === 'Hips')!.getTransformNode()!;
    const knee = rig.bones.find((bone) => bone.name === 'ShinL')!.getTransformNode()!;
    let flexion = 0;
    for (const speed of [1.5, 4.8, 0]) {
      for (let frame = 0; frame < 90; frame++) {
        captain.update(1 / 60, speed, true);
        expect(hips.position.y).toBeGreaterThan(0.8);
        expect(hips.position.y).toBeLessThanOrEqual(0.91);
        expect(knee.rotation.x).toBeGreaterThan(-0.09);
        expect(knee.rotation.x).toBeLessThan(2.5);
        flexion = Math.max(flexion, knee.rotation.x);
      }
    }
    expect(flexion).toBeGreaterThan(0.8);
    const rest = head.computeWorldMatrix(true).clone();
    captain.update(1 / 60, 0, true);
    expect(head.computeWorldMatrix(true).equalsWithEpsilon(rest, 1e-5)).toBe(true);
  } finally {
    engine.dispose();
  }
});

it('fits either figure to one skeleton, keeping the eyelids, boots and accessories independent', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const captain = await createCaptain(scene);
    const part = (material: string) =>
      scene.meshes.find((m) => m.name.startsWith('Uniform') && m.material?.name === 'Captain ' + material)!;
    const locks = scene.meshes.find((m) => m.name === 'Tresses')!;
    const skin = part('Skin'),
      coat = part('Coat'),
      boot = part('Boot');
    const bind = (mesh: typeof skin) => mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const original = bind(skin);
    const shoulders = bind(coat);
    const sole = bind(boot);
    expect(locks.isEnabled()).toBe(false);
    const female = { ...starterLook, female: true, beard: false, hat: false, queue: false };
    captain.dress(female);
    expect(locks.isEnabled()).toBe(true);
    expect(scene.skeletons).toHaveLength(1);
    expect(
      scene.meshes.filter((m) => m.name.startsWith('Beard') || m.name.startsWith('Queue')).every((m) => !m.isEnabled()),
    ).toBe(true);
    // The heels share a material with the leather satchel, which follows the fitted belt.
    const heel = bind(boot);
    for (let i = 0; i < sole.length; i += 3) {
      if (sole[i + 1]! < 0.46) expect(heel.slice(i, i + 3)).toEqual(sole.slice(i, i + 3));
    }
    const fitted = bind(skin);
    let jaw = 0,
      shoulder = 0;
    for (let i = 0; i < original.length; i += 3) {
      if (original[i + 1]! > 1.56 && original[i + 1]! < 1.605) {
        jaw = Math.max(jaw, Math.abs(original[i]!) - Math.abs(fitted[i]!));
      }
    }
    const uniform = bind(coat);
    for (let i = 0; i < shoulders.length; i += 3) {
      if (shoulders[i + 1]! > 1.32 && shoulders[i + 1]! < 1.44) {
        shoulder = Math.max(shoulder, Math.abs(shoulders[i]!) - Math.abs(uniform[i]!));
      }
    }
    expect(jaw).toBeGreaterThan(0.005);
    expect(shoulder).toBeGreaterThan(0.015);
    for (const mesh of [skin, coat]) {
      const normals = mesh.getVerticesData(VertexBuffer.NormalKind)!;
      expect(normals).toHaveLength(bind(mesh).length);
      expect(normals.every(Number.isFinite)).toBe(true);
    }
    const buffer = skin.getVertexBuffer(VertexBuffer.PositionKind);
    captain.dress({ ...female, hat: true, coat: 'Juniper' });
    expect(skin.getVertexBuffer(VertexBuffer.PositionKind)).toBe(buffer);
    captain.dress(starterLook);
    expect(locks.isEnabled()).toBe(false);
    expect(bind(skin)).toEqual(original);
    expect(bind(coat)).toEqual(shoulders);
  } finally {
    engine.dispose();
  }
});

it('carries the shoulders opposite the pelvis with a steady gaze and relaxed hands at rest', async () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const captain = await createCaptain(scene);
    const bone = (name: string) => scene.skeletons[0]!.bones.find((b) => b.name === name)!.getTransformNode()!;
    const hips = bone('Hips'),
      waist = bone('Spine'),
      chest = bone('Chest'),
      neck = bone('Neck'),
      head = bone('Head');
    const fingers = bone('FingersR'),
      wrist = bone('WristR'),
      tie = bone('Ponytail');
    const step = 0.74 / 1.5;
    for (const sign of [1, -1]) {
      captain.update((sign === 1 ? 4.5 : 1) * step, 1.5, false);
      const shoulders = hips.rotation.y + waist.rotation.y + chest.rotation.y;
      expect(sign * hips.rotation.y).toBeLessThan(-0.06);
      expect(sign * shoulders).toBeGreaterThan(0.12);
      expect(Math.abs(shoulders + neck.rotation.y + head.rotation.y)).toBeLessThan(0.04);
      expect(sign * chest.rotation.y).toBeGreaterThan(0.07);
      expect(sign * tie.rotation.z).toBeLessThan(-0.12);
    }
    captain.update(0.5 * step, 1.5, false);
    expect(waist.rotation.z).toBeGreaterThan(0.04);
    expect(chest.rotation.z).toBeLessThan(-0.018);
    expect(Math.abs(wrist.rotation.x)).toBeGreaterThan(0.02);
    captain.update(1.2, 4.8, false);
    expect(hips.rotation.x + waist.rotation.x + chest.rotation.x).toBeGreaterThan(0.13);
    expect(fingers.rotation.z).toBeLessThan(-0.73);
    captain.update(1.5, 0, true);
    expect(fingers.rotation.z).toBeGreaterThan(-0.2);
    const rest = [chest, head, wrist, tie].map((b) => b.rotation.clone());
    captain.update(3.2, 0, true);
    for (const [i, b] of [chest, head, wrist, tie].entries())
      expect(b.rotation.equalsWithEpsilon(rest[i]!, 1e-5)).toBe(true);
  } finally {
    engine.dispose();
  }
});

it.each([
  { speed: 1.5, step: 0.74, female: false },
  { speed: 1.5, step: 0.74, female: true },
  { speed: 4.8, step: 1.56, female: false },
  { speed: 4.8, step: 1.56, female: true },
])('moves the skinned shoulder line smoothly at $speed m/s (female=$female)', async ({ speed, step, female }) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const captain = await createCaptain(scene);
    captain.dress({ ...starterLook, female });
    const rig = scene.skeletons[0]!;
    const jacket = scene.meshes.find((m) => m.material?.name === 'Captain Coat')!;
    const bind = jacket.getVerticesData(VertexBuffer.PositionKind)!;
    // Track cloth over each shoulder blade, rather than testing an unweighted
    // bone or mistaking movement of the sleeves for movement of the chest.
    const shoulder = (side: number) => {
      let best = Infinity,
        offset = 0;
      for (let i = 0; i < bind.length; i += 3) {
        const d = Math.hypot(bind[i]! - side * 0.144, bind[i + 1]! - 1.418, bind[i + 2]! + 0.09);
        if (d < best) {
          best = d;
          offset = i;
        }
      }
      expect(best).toBeLessThan(0.026);
      return offset;
    };
    const shoulders = skinnedSample(jacket, [shoulder(-1), shoulder(1)]);
    const dt = (2 * step) / (speed * 90);
    captain.update((3 * step) / speed, speed, true);
    const frames = Array.from({ length: 92 }, () => {
      captain.update(dt, speed, true);
      rig.prepare(true);
      const points = shoulders.getPositionData(true)!;
      const a = Vector3.FromArray(points, 0);
      const b = Vector3.FromArray(points, 3);
      return { x: 0.5 * (a.x + b.x), y: 0.5 * (a.y + b.y), roll: a.y - b.y, turn: a.z - b.z };
    });
    const range = (key: keyof (typeof frames)[number]) => {
      const values = frames.map((f) => f[key]);
      return Math.max(...values) - Math.min(...values);
    };
    const delta = frames.slice(1).map((f, i) => f.y - frames[i]!.y);
    const acceleration = Math.max(...delta.slice(1).map((v, i) => Math.abs(v - delta[i]!) / (dt * dt)));
    expect(range('x')).toBeGreaterThan(speed === 1.5 ? 0.085 : 0.05);
    expect(range('x')).toBeLessThan(0.12);
    expect(range('turn')).toBeGreaterThan(0.09);
    expect(range('roll')).toBeGreaterThan(0.025);
    expect(range('y')).toBeGreaterThan(0.035);
    expect(range('y')).toBeLessThan(0.115);
    expect(acceleration).toBeLessThan(36);
  } finally {
    engine.dispose();
  }
});

it.each([
  { speed: 1.5, step: 0.74 },
  { speed: 4.8, step: 1.56 },
])('finishes a step on key-up with the support boot fixed at $speed m/s', async ({ speed, step }) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const captain = await createCaptain(scene);
    const bone = (name: string) => scene.skeletons[0]!.bones.find((b) => b.name === name)!.getTransformNode()!;
    const position = (name: string) => bone(name).computeWorldMatrix(true).getTranslation();
    for (const side of ['L', 'R']) {
      const other = side === 'L' ? 'R' : 'L';
      captain.update(((side === 'L' ? 4 : 5) * step) / speed, speed, true);
      const support = position('Foot' + side);
      const lifted = position('Foot' + other);
      expect(lifted.y - support.y).toBeGreaterThan(0.1);
      for (let frame = 0; frame < 9; frame++) {
        captain.update(1 / 60, 0, true);
        expect(Vector3.Distance(position('Foot' + side), support)).toBeLessThan(0.001);
      }
      expect(position('Foot' + other).y).toBeLessThan(0.1);
      captain.update(0.5, 0, true);
      for (const name of ['FootR', 'FootL']) expect(position(name).y).toBeCloseTo(0.094, 4);
    }
  } finally {
    engine.dispose();
  }
});
