import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { Scene } from '@babylonjs/core/scene';
import type { CrewLod, SkipperLook } from '@aos/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import type { CrewMaterial } from './crewMaterial';
import { createCrew } from './crewView';
import brig from './specs/hero-merchant.json';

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

const engines: NullEngine[] = [];
afterEach(() => {
  for (const engine of engines.splice(0)) engine.dispose();
});

function fixture() {
  const engine = new NullEngine();
  engines.push(engine);
  const scene = new Scene(engine);
  const material = new PBRMaterial('Deck cloth', scene);
  const meshes = ['DeckhandNear', 'DeckhandDistant', 'SkipperNear', 'SkipperDistant'].map((name) => {
    const mesh = CreateBox(name, {}, scene);
    mesh.material = material;
    return mesh;
  });
  const watch = createCrew(
    meshes,
    brig.crewStations,
    brig.anchors.capstan.z,
    brig.capstanDeck,
    brig.id,
    'brig',
    new Map(),
  );
  const figures = material.pluginManager!.getPlugin<CrewMaterial>('Deck figures')!;
  const buffer = new UniformBuffer(engine);
  vi.spyOn(buffer, 'updateFloat2').mockImplementation(() => {});
  const parts = vi.spyOn(buffer, 'updateFloat4').mockImplementation(() => {});
  const dyes = vi.spyOn(buffer, 'updateColor3').mockImplementation(() => {});
  function bind() {
    parts.mockClear();
    dyes.mockClear();
    figures.bindForSubMesh(buffer);
    return {
      parts: parts.mock.calls[0],
      dyes: Object.fromEntries(dyes.mock.calls.map(([key, { r, g, b }]) => [key, new Color3(r, g, b)])),
    };
  }
  function update(lod: CrewLod, skipper?: SkipperLook) {
    watch.update(
      lod,
      0,
      {
        skipper,
        sails: 'furled',
        lightsOn: false,
        apparentWindRelRad: 0,
        apparentWindSpeedMs: 0,
        sailFill: 0,
        speedMs: 0,
      },
      false,
      0,
      0,
      0,
    );
    return bind();
  }
  return { meshes, figures, bind, update };
}

it('retints the painted swatches in linear light and reserves outfit 3 for both skipper meshes', () => {
  const { meshes, update } = fixture();
  const { dyes } = update('full', look);
  for (const [name, swatch, expected] of [
    ['skipperCoat', '#23425b', look.coat],
    ['skipperSash', '#ecdab5', look.sash],
    ['skipperSkin', '#bf805a', look.skin],
    ['skipperHair', '#4e3c30', look.hair],
  ] as const) {
    const dyed = Color3.FromHexString(swatch).toLinearSpace(true).multiply(dyes[name]!);
    expect(dyed.toGammaSpace(true).toHexString().toLowerCase()).toBe(expected);
  }
  expect(dyes.skipperHair!.b).toBeGreaterThan(10);
  expect(update('simple', look).dyes).toEqual(dyes);
  for (const mesh of meshes) {
    const livery = mesh.getVertexBuffer('crewLivery')!.getFloatData(mesh.thinInstanceCount)!;
    for (let i = 0; i < mesh.thinInstanceCount; i++) {
      expect(livery[i * 4]).toBe(mesh.name.startsWith('Skipper') ? 3 : i % 3);
    }
  }
});

it('switches accessories independently and restores the original crew on null or omitted looks', () => {
  const { figures, bind, update } = fixture();
  const original = update('full');
  expect(original.parts).toEqual(['skipperParts', 0, 1, 1, 1]);
  for (const colour of Object.values(original.dyes)) expect(colour).toEqual(Color3.White());
  expect(update('full', look).parts).toEqual(['skipperParts', 1, 0, 1, 0]);
  expect(update('simple', { ...look, hat: true }).parts).toEqual(['skipperParts', 1, 1, 1, 0]);
  expect(update('simple', { ...look, beard: false, queue: true }).parts).toEqual(['skipperParts', 1, 0, 0, 1]);
  for (const lod of ['full', 'simple'] as const) {
    expect(update(lod, { ...look, female: true, beard: false }).parts).toEqual(['skipperParts', 2, 0, 0, 0]);
  }
  figures.setSkipper(null);
  expect(bind()).toEqual(original);
  update('full', look);
  expect(update('full')).toEqual(original);
});
