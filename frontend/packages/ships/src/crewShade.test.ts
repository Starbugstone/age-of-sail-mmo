import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { expect, it, vi } from 'vitest';
import { createCrewShade } from './crewShade';
import { createStance } from './figure';

it('moves the shade under the men without announcing a new geometry, which would rebuild the shader setup', () => {
  const engine = new NullEngine();
  try {
    const { mesh, place, upload } = createCrewShade(new Scene(engine), 1);
    const update = vi.spyOn(mesh.getVertexBuffer('position')!, 'update');
    const announced = vi.fn();
    mesh.geometry!.onGeometryUpdated = announced;
    place(0, createStance(), { x: 0, y: 2, z: 0, yaw: 0, slopeX: 0, slopeZ: 0, job: 'rail' }, 0);
    upload();
    expect((update.mock.calls[0]![0] as Float32Array)[1]).toBeCloseTo(2.012);
    expect(announced).not.toHaveBeenCalled();
  } finally {
    engine.dispose();
  }
});
