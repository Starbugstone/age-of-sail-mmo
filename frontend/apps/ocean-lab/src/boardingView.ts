import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Vector3, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder';
import type { BoardingParty, ShipVisual } from '@aos/contracts';
import { patrol, type Encounter } from '@aos/trade-lab';
import { createRushView } from './rushView';

/** All endpoints follow the rolled decks. Only the authority decides when a grapple holds. */
export function createBoardingView(pirate: ShipVisual) {
  const scene = pirate.root.getScene();
  let rush: ReturnType<typeof createRushView> | undefined;
  const rope = new StandardMaterial('tarred boarding rope', scene);
  rope.diffuseColor.set(0.28, 0.2, 0.11);
  rope.specularColor.setAll(0.04);
  const timber = new StandardMaterial('boarding oak', scene);
  timber.diffuseColor.set(0.66, 0.59, 0.48);
  timber.specularColor.setAll(0.03);
  const oak = new DynamicTexture('weathered planks', { width: 128, height: 512 }, scene, true);
  const c = oak.getContext() as CanvasRenderingContext2D;
  c.fillStyle = '#452e20';
  c.fillRect(0, 0, 128, 512);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = ['#a7825d', '#987756', '#ad9068', '#9e7954'][i]!;
    c.fillRect(i * 32 + 1, 0, 30, 512);
    c.fillStyle = '#48280948';
    for (let j = 0; j < 20; j++) c.fillRect(i * 32 + 3 + ((j * 7) % 27), (j * 83) % 489, 1, 39 + j * 6);
  }
  for (let y = 24; y < 512; y += 66) {
    c.fillStyle = '#513823';
    c.fillRect(0, y, 128, 9);
    c.fillStyle = '#927553';
    c.fillRect(0, y, 128, 6);
    c.fillStyle = '#372c25';
    c.fillRect(8, y, 5, 5);
    c.fillRect(115, y, 5, 5);
  }
  oak.update();
  timber.diffuseTexture = oak;
  const lines = [-3.8, 0, 3.8].map(() =>
    CreateCylinder('grapnel line', { height: 1, diameter: 0.115, tessellation: 6 }, scene),
  );
  const bridges = [-1.8, 1.8].map(() => CreateBox('boarding plank', { width: 0.95, height: 1, depth: 0.11 }, scene));
  const gear = [...lines, ...bridges];
  for (const m of gear) {
    m.isPickable = false;
    m.rotationQuaternion = Quaternion.Identity();
    m.material = lines.includes(m) ? rope : timber;
    m.setEnabled(false);
  }
  const anchor = (ship: ShipVisual, side: number, z: number, inset: number, height: number) =>
    Vector3.TransformCoordinates(
      new Vector3(side * (ship.spec.beamM / 2 - inset), ship.spec.beamM * 0.36 + height, z),
      ship.root.getWorldMatrix(),
    );
  return {
    update(this: void, ship: ShipVisual, e: Encounter | null, still: boolean): BoardingParty | undefined {
      if (e?.rush?.stage === 'latched' && !e.outcome) rush ??= createRushView(pirate);
      const defenders = rush?.update(ship, e, still);
      const g = e?.grapple;
      if (!e?.boardAt || !g || e.outcome) {
        for (const m of gear) m.setEnabled(false);
        return defenders;
      }
      ship.root.computeWorldMatrix(true);
      pirate.root.computeWorldMatrix(true);
      const age = patrol.boardSec - e.boardAt + e.elapsed;
      const otherSide = -g.side * g.direction;
      const inverse = ship.root.getWorldMatrix().clone().invert();
      const landing: Vector3[] = [];
      for (const [i, m] of gear.entries()) {
        const plank = i >= lines.length;
        const z = plank ? (i === 3 ? -1.8 : 1.8) : (i - 1) * 3.8;
        const start = anchor(ship, g.side, z, plank ? 0.85 : 0.22, plank ? 0.37 : 0.97);
        const end = anchor(pirate, otherSide, z * g.direction, plank ? 0.95 : 0.22, plank ? 0.37 : 0.97);
        const dir = end.subtract(start);
        if (plank) {
          landing.push(Vector3.TransformCoordinates(anchor(pirate, otherSide, z * g.direction, 0.83, 0), inverse));
        }
        const amount = still ? 1 : Math.min(1, Math.max(0, plank ? (age - 2.7) * 3 : (age - i * 0.18) * 2.5));
        m.setEnabled(amount > 0 && (!plank || age >= 2.7));
        m.position.copyFrom(start).addInPlace(dir.scale(0.5 * amount));
        m.scaling.y = dir.length() * amount;
        dir.normalize();
        const across = Vector3.Cross(dir, Vector3.Up()).normalize();
        Quaternion.RotationQuaternionFromAxisToRef(across, dir, Vector3.Cross(across, dir), m.rotationQuaternion!);
      }
      return { age, beam: ship.spec.beamM, side: g.side, defenders: false, landing };
    },
    dispose() {
      rush?.dispose();
      for (const m of gear) m.dispose();
      timber.dispose();
      oak.dispose();
      rope.dispose();
    },
  };
}
