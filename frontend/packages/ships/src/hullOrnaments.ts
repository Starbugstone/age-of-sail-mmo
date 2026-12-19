import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { attachOrnaments } from './shipDetail';
import type { ShipVisual, ShipVisualSpec, Vec3 } from '@aos/contracts';

// Plank heights sampled from hull.py's deck_surface after the shipyard scales each hull.
// The brig has a companionway to starboard. The trader has a mizzen aft of the wheel.
const quarterdeck: Record<string, Vec3 & { scale: number }> = {
  'hero-merchant': { x: -1.1, y: 3.6102, z: -7.84, scale: 0.46 },
  'three-mast-trader': { x: 0, y: 3.2363, z: -6.9, scale: 0.43 },
  'lateen-coaster': { x: 0, y: 1.989, z: -2.95, scale: 0.32 },
};

type Mount = Pick<ShipVisual, 'root' | 'spec'>;

function workshop({ root, spec }: Mount, gilded: boolean) {
  const scene = root.getScene();
  const parts: Mesh[] = [];
  const scale = spec.beamM / 8;
  const trim = gilded ? '#ffe095' : '#be8744';
  const finish = new StandardMaterial('weathered iron', scene);
  finish.specularColor.set(0.27, 0.21, 0.14);
  finish.emissiveColor.set(0.065, 0.049, 0.032);
  function paint(mesh: Mesh, hex: string) {
    const c = Color3.FromHexString(hex);
    const colors = [];
    for (let i = 0; i < mesh.getTotalVertices(); i++) colors.push(c.r, c.g, c.b, 1);
    mesh.setVerticesData(VertexBuffer.ColorKind, colors);
    parts.push(mesh);
  }
  function model(x: number, y: number, z: number, side: number, fitted = false) {
    const base = CreateBox(
      'oxblood timber',
      { width: side ? 0.72 : 1.45, height: side ? 1.35 : 0.82, depth: side ? 1.45 : 1.6 },
      scene,
    );
    base.position.set(x, y - (side ? 0.22 : 0.54), z);
    paint(base, gilded ? '#be7337' : '#793720');
    if (fitted) {
      const port = CreateBox('gun port', { width: 0.14, height: 1.04, depth: 1.18 }, scene);
      port.position.set(x + side * 0.37, y, z);
      paint(port, '#170f0b');
      const lid = CreateBox('raised shutter', { width: 0.82, height: 0.12, depth: 1.31 }, scene);
      lid.position.set(x + side * 0.65, y + 0.69, z);
      lid.rotation.z = side * 0.33;
      paint(lid, '#9b4e2c');
      for (const dz of [-0.46, 0.46]) {
        const hinge = CreateBox('shutter strap', { width: 0.84, height: 0.15, depth: 0.09 }, scene);
        hinge.position.set(lid.position.x, lid.position.y, z + dz);
        hinge.rotation.z = lid.rotation.z;
        paint(hinge, '#362f29');
      }
    }
    if (!side) {
      const collar = CreateBox('painted edge', { width: 1.55, height: 0.12, depth: 1.69 }, scene);
      collar.position.set(x, y - 0.39, z);
      paint(collar, trim);
      const iron = CreateCylinder('cast iron', { height: 1.36, diameter: 1.1, tessellation: 12 }, scene);
      iron.rotation.x = Math.PI / 2;
      iron.position.set(x, y, z - 0.18);
      paint(iron, '#273236');
      const boss = CreateCylinder('medallion', { height: 0.18, diameter: 0.62, tessellation: 12 }, scene);
      boss.rotation.x = Math.PI / 2;
      boss.position.set(x, y, z - 0.89);
      paint(boss, trim);
    }
    for (const [offset, width, diameter, colour] of [
      [0.33, 0.36, 1.34, '#1a2125'],
      [0.53, 0.14, 1.23, trim],
      [1.01, 1.02, 0.92, '#394345'],
      [0.82, 0.11, 1.04, '#111921'],
      [1.45, 0.26, 1.08, '#19242a'],
      [1.61, 0.14, 1.12, trim],
      [muzzleOffset, 0.035, 0.83, '#080e15'],
    ] as const) {
      if (fitted && offset < 1) continue;
      const relief = CreateCylinder(
        'iron',
        { height: width, diameter: fitted ? diameter * 0.57 : diameter, tessellation: 12 },
        scene,
      );
      if (side) relief.rotation.z = Math.PI / 2;
      else relief.rotation.x = Math.PI / 2;
      relief.position.set(x + side * offset, y, z + (side ? 0 : offset));
      paint(relief, colour);
    }
  }
  function merge(name: string) {
    const mesh = Mesh.MergeMeshes(parts, true)!;
    parts.length = 0;
    mesh.name = name;
    mesh.parent = root;
    mesh.scaling.setAll(scale);
    mesh.isPickable = false;
    mesh.material = finish;
    return mesh;
  }
  return { model, merge, finish, scale, scene, paint, trim };
}

const batterySlots = [1, 2, 0, 3];
const muzzleOffset = 1.69;

/** Ship-local end of the actual barrel, using the same station order as the shipwright. */
export function gunMuzzle(spec: ShipVisualSpec, station: number, side: -1 | 1): Vec3 {
  const point = spec.anchors['ornament' + batterySlots[station - 1]]!;
  const scale = spec.beamM / 8;
  return { x: side * (point.x + muzzleOffset * scale), y: point.y + 0.12 * scale, z: point.z };
}

// Use the shipwright's paired hardpoints, starting amidships. All the ports,
// hinged lids, hoops and muzzles on an equipped hull share a single draw.
export function createBattery(ship: Mount) {
  let pairs = 0;
  let battery: Mesh | undefined;
  function dispose() {
    battery?.dispose(false, true);
    battery = undefined;
    pairs = 0;
  }
  function setGunPairs(count: number) {
    if (pairs === count) return false;
    dispose();
    if (!count) return true;
    const { model, merge, scale, finish } = workshop(ship, false);
    for (const slot of batterySlots.slice(0, count)) {
      const point = ship.spec.anchors['ornament' + slot]!;
      for (const side of [-1, 1]) model((side * point.x) / scale, point.y / scale + 0.12, point.z / scale, side, true);
    }
    battery = merge('Fitted broadside');
    attachOrnaments(ship.root, finish, [battery]);
    pairs = count;
    return true;
  }
  return { setGunPairs, dispose };
}

/** Painted silhouettes for the lab camera. Only the decorative trim is a purchase. */
export function createHullOrnaments({ root, spec }: Pick<ShipVisual, 'root' | 'spec'>, gilded = false) {
  const mount = quarterdeck[spec.id]!;
  const { model, merge, finish, scale, scene, paint, trim } = workshop({ root, spec }, gilded);
  const bow = spec.anchors.cathead!;
  for (const side of [-1, 1]) {
    for (const [name, point] of Object.entries(spec.anchors)) {
      if (name.startsWith('ornament')) model((side * point.x) / scale, point.y / scale + 0.12, point.z / scale, side);
    }
    model(side * 1.52, bow.y / scale + 0.44, bow.z / scale, 0);
  }
  const fixed = merge('bow and broadsides');
  model(0, 0, 0, 0);
  // Extend the lower edge into the sloping planks so the rim stays seated at every yaw.
  const pivot = CreateCylinder('turntable', { diameter: 2.24, height: 0.7, tessellation: 12 }, scene);
  pivot.position.y = -0.94;
  paint(pivot, trim);
  const deck = merge('quarterdeck');
  deck.position.set(mount.x, mount.y + 1.08 * mount.scale, mount.z);
  deck.scaling.setAll(mount.scale);
  attachOrnaments(root, finish, [fixed, deck]);
  return {
    gilded,
    deck,
    dispose() {
      fixed.dispose();
      deck.dispose();
      finish.dispose();
    },
  };
}
