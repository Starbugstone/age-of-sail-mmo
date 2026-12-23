import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { paintFacades, setFacadeQuality } from './facadeMaterial';

// The null engine has no array textures.
const shown = vi.hoisted(() => new Set<{ size: number }>());
vi.mock('@babylonjs/core/Materials/Textures/rawTexture2DArray', () => ({
  RawTexture2DArray: class {
    constructor(
      _data: Uint8Array,
      readonly size: number,
    ) {
      shown.add(this);
    }
    dispose() {
      shown.delete(this);
    }
  },
}));

class Painter {
  static all: Painter[] = [];
  onmessage?: (e: { data: unknown }) => void;
  onerror?: () => void;
  asked = 0;
  terminate = vi.fn();
  constructor() {
    Painter.all.push(this);
  }
  postMessage(request: { tile: number }) {
    this.asked = request.tile;
  }
  deliver() {
    const { asked: tile } = this;
    this.onmessage!({ data: { tile, paint: new Uint8Array(4), lights: new Uint8Array(1) } });
  }
}

beforeEach(() => {
  Painter.all = [];
  shown.clear();
  vi.stubGlobal('Worker', Painter);
  vi.stubGlobal('location', { href: 'http://localhost/' });
});
afterEach(() => vi.unstubAllGlobals());

const town = () => {
  const scene = new Scene(new NullEngine());
  const paint = (quality: 'low' | 'high') =>
    paintFacades(scene, new StandardMaterial('wall', scene), { lampLevel: 0 }, quality);
  const sizes = () => [...shown].map((t) => t.size);
  return { scene, paint, sizes };
};

it('fetches the pictures of the preset in use, and swaps them when it changes', () => {
  const { scene, paint, sizes } = town();
  paint('low');
  paint('low');
  expect(Painter.all.map((p) => p.asked)).toEqual([64]);
  Painter.all[0]!.deliver();
  expect(sizes()).toEqual([64, 32]);
  setFacadeQuality(scene, 'high');
  setFacadeQuality(scene, 'medium');
  expect(Painter.all.map((p) => p.asked)).toEqual([64, 128]);
  expect(sizes()).toEqual([64, 32]);
  // Back before they came: the big ones are not wanted any more.
  setFacadeQuality(scene, 'low');
  expect(Painter.all[1]!.terminate).toHaveBeenCalled();
  Painter.all.at(-1)!.deliver();
  expect(sizes()).toEqual([64, 32]);
  expect(scene.getWaitingItemsCount()).toBe(0);
});

it('does not hold up the scene when the painter fails, and tries again with the next town', () => {
  const { scene, paint } = town();
  paint('high');
  expect(scene.getWaitingItemsCount()).toBe(1);
  Painter.all[0]!.onerror?.();
  expect(scene.getWaitingItemsCount()).toBe(0);
  paint('high');
  expect(Painter.all).toHaveLength(2);
});
