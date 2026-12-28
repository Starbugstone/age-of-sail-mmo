import { starCatalogue } from './starCatalogue';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import { CelestialClock, rotateSky, starDirection } from './celestial';
import { createStarField, Firmament, starGeometry } from './starField';

const observer = { utcMs: Date.UTC(2026, 11, 28, 20), lat: 45.4408, lon: 12.3155, localNorth: Math.PI / 2 };

describe('batched real stars and planets', () => {
  it('uses four billboard corners for every catalogue entry and five planet slots', () => {
    const geometry = starGeometry(observer.utcMs, starCatalogue);
    expect(geometry.positions).toHaveLength((5041 + 5) * 4 * 3);
    expect(geometry.indices).toHaveLength((5041 + 5) * 6);
    for (const i of [0, 100, 5040]) {
      const p = starDirection(starCatalogue[i]!, observer.utcMs);
      for (let corner = 0; corner < 4; corner++) {
        expect(geometry.positions.slice(i * 12 + corner * 3, i * 12 + corner * 3 + 3)).toEqual([p.x, p.y, p.z]);
        expect(geometry.normals[i * 12 + corner * 3 + 1]).toBe(starCatalogue[i]![3]);
      }
    }
  });
  it('turns the Milky Way and stars by the same dated rotation including harbour orientation', () => {
    const state = new CelestialClock().at(observer);
    const firmament = new Firmament();
    firmament.setRotation(state.rotation);
    const vector = starDirection(starCatalogue[0]!, observer.utcMs);
    const expected = rotateSky(state.rotation, vector);
    const actual = firmament.look([vector.x, vector.y, vector.z], new Vector3());
    expect(actual.asArray()).toEqual([expected.x, expected.y, expected.z]);
  });
  it('updates planet suffixes in one mesh without changing catalogue brightness or adding a draw', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const field = createStarField(scene, '', [], []);
      const state = new CelestialClock().at(observer);
      field.setState(state);
      expect(field.ready).toBe(false);
      await field.whenReady();
      expect(field.ready).toBe(true);
      expect(field.catalogueCount).toBe(5041);
      expect(field.mesh.alphaIndex).toBe(-2);
      expect(field.material.depthFunction).toBe(Constants.LEQUAL);
      const shader = field.material.shaderPath;
      expect(typeof shader).toBe('object');
      if (typeof shader !== 'string')
        expect(shader.vertexSource).toContain('gl_Position=vec4(p.xy+at*size*pixel*p.w,p.w,p.w)');
      expect(scene.meshes).toHaveLength(1);
      expect(field.mesh.getTotalVertices()).toBe((starCatalogue.length + 5) * 4);
      const positions = field.mesh.getVerticesData('position')!;
      const normals = field.mesh.getVerticesData('normal')!;
      for (const [i, planet] of state.planets.entries()) {
        const offset = (starCatalogue.length + i) * 12;
        const p = rotateSky(state.rotation, {
          x: positions[offset]!,
          y: positions[offset + 1]!,
          z: positions[offset + 2]!,
        });
        expect(p.x).toBeCloseTo(planet.x, 6);
        expect(p.y).toBeCloseTo(planet.y, 6);
        expect(p.z).toBeCloseTo(planet.z, 6);
        expect(normals[offset + 1]).toBeCloseTo(planet.magnitude, 6);
      }
      field.setState(null);
      expect(field.mesh.getTotalVertices()).toBeLessThan(5041 * 4);
      field.setState(state);
      expect(field.mesh.getTotalVertices()).toBe((starCatalogue.length + 5) * 4);
      expect(field.mesh.getVerticesData('normal')![(starCatalogue.length + 1) * 12 + 1]).toBeCloseTo(
        state.planets[1]!.magnitude,
        6,
      );
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
  it('reports a deferred catalogue failure without showing the fixture as a real sky', async () => {
    vi.doMock('./starCatalogue', () => {
      throw new Error('test network failure');
    });
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onError = vi.fn();
    try {
      const field = createStarField(scene, '', [], [], onError);
      field.setState(new CelestialClock().at(observer));
      await field.whenReady();
      expect(field.ready).toBe(false);
      expect(field.catalogueCount).toBe(0);
      expect(onError).toHaveBeenCalledOnce();
      expect(onError.mock.calls[0]![0]).toBeInstanceOf(Error);
      expect(field.mesh.isEnabled()).toBe(false);
    } finally {
      vi.doUnmock('./starCatalogue');
      scene.dispose();
      engine.dispose();
    }
  });
});
