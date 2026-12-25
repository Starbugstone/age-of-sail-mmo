import { describe, expect, it } from 'vitest';
import { PhaseAtlas } from './dispersion';
import {
  crestsOffshore,
  surf,
  surfCrest,
  surfFragmentGLSL,
  surfFragmentLiteGLSL,
  surfGLSL,
  surfHeight,
  surfReachM,
  surfSection,
  surfShape,
  surfVertexGLSL,
} from './surf';
import { waterFragment, waterVertex } from './waterShader';
import { preset } from '../tests/preset';

/** Metres offshore of the crest numbered `n` at one place on the coast, after `passed` crests. */
function crestAt(n: number, passed: number) {
  let lo = 0,
    hi = 400;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (surfCrest(mid, 0.2, 0.7, passed) < n) lo = mid;
    else hi = mid;
  }
  return lo;
}

describe('breakers', () => {
  it('run in towards the beach and bunch up as they come', () => {
    const start = crestAt(12, 9);
    const steps = [9.25, 9.5, 9.75].map((passed) => crestAt(12, passed));
    expect(start).toBeGreaterThan(20);
    expect([start, ...steps]).toEqual([start, ...steps].sort((a, b) => b - a));
    const lengths = [9, 10, 11].map((passed) => crestAt(13, passed) - crestAt(12, passed));
    expect(lengths[0]!).toBeGreaterThan(lengths[1]!);
    expect(lengths[1]!).toBeGreaterThan(lengths[2]!);
    expect(crestsOffshore(0)).toBe(0);
    expect(crestsOffshore(-5)).toBe(0);
  });

  it('stand up steeply in front and fall away slowly behind', () => {
    expect(surfShape(surf.crestAt)).toBe(1);
    expect(surfShape(0)).toBe(0);
    expect(surfShape(1)).toBeCloseTo(0, 12);
    const half = (from: number, to: number) => {
      for (let f = from; f <= to; f += 0.001) if (surfShape(f) >= 0.5 !== surfShape(from) >= 0.5) return f;
      return NaN;
    };
    const front = surf.crestAt - half(surf.faceFrom, surf.crestAt),
      behind = half(surf.crestAt, 1) - surf.crestAt;
    expect(behind).toBeGreaterThan(1.8 * front);
  });

  it('repeat without a seam when the clock laps and across chart tiles', () => {
    for (const [x, z] of [
      [0, 0],
      [0.31, 0.77],
    ] as const) {
      expect(surfSection(3 + surf.crestCycle, x, z)).toBeCloseTo(surfSection(3, x, z), 9);
      expect(surfSection(3, x + 1, z - 2)).toBeCloseTo(surfSection(3, x, z), 9);
      expect(surfCrest(40, x + 1, z - 2, 5)).toBeCloseTo(surfCrest(40, x, z, 5), 9);
    }
  });

  it('grow with the sea within a limit and leave quiet stretches', () => {
    expect(surfHeight(0)).toBeLessThan(0.5);
    expect(surfHeight(2)).toBeGreaterThan(surfHeight(1));
    expect(surfHeight(50)).toBe(3.1);
    const sections = Array.from({ length: 400 }, (_, i) => surfSection(i % 20, i / 57, i / 91));
    expect(Math.min(...sections)).toBeLessThan(0.1);
    expect(Math.max(...sections)).toBeGreaterThan(0.95);
    expect(surfReachM.low).toBeLessThan(surfReachM.medium);
    expect(surfReachM.medium).toBeLessThan(surfReachM.high);
  });

  it('use the same crests in the vertices, the pixels and the bursts on the rocks', () => {
    const count = `${surf.pace}*(sqrt(max(offshore,0.)+${surf.shelfM}.0)-${Math.sqrt(surf.shelfM)}.0)+surfState.x+bend`;
    for (const stage of [waterVertex, waterFragment]) {
      expect(stage).toContain(count);
      expect(stage).toContain('.40*sin(2.*a.x+a.y)+.27*sin(3.*a.y-2.*a.x+1.7)+.13*sin(6.*a.x+5.*a.y+.6)');
      expect(stage).toContain(
        '.50+.28*sin(25.*n+3.*a.x+4.*a.y)+.25*sin(11.*n-5.*a.x+7.*a.y+2.1)+.27*sin(18.*n+13.*a.x-9.*a.y+.8)',
      );
    }
  });

  it('leave the open sea its own program, with the lapping foam and no breakers', () => {
    for (const quality of ['WATER_LOW', 'WATER_MEDIUM', 'WATER_HIGH'])
      for (const stage of [waterVertex, waterFragment]) {
        expect(preset(stage, [quality])).not.toMatch(/surfState|surfWave|surfCrest/);
        expect(preset(stage, [quality, 'SURF'])).toContain('surfCrest(');
        expect(preset(waterFragment, [quality])).toContain('float spill=');
        expect(preset(waterFragment, [quality, 'SURF'])).not.toContain('float spill=');
      }
  });

  it('whiten each crest by its own stretch of coast in every pixel', () => {
    for (const pixels of [surfFragmentGLSL, surfFragmentLiteGLSL]) {
      expect(pixels.match(/surfSection\(n,/g)).toHaveLength(1);
      expect(pixels).toMatch(/body=[^;]*section|body=[^;]*surfSection/i);
    }
  });

  it('stay white on Medium and Low until they end, however tall', () => {
    const smoothstep = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    // The shader's own lines: they read the same in both languages.
    const script = (glsl: string) => glsl.replace(/\b(float|vec2) (?=\w+=)/g, 'let ');
    const body = (name: string) => script(new RegExp(`${name}\\([^)]*\\)\\{([\\s\\S]*?)\\n?\\}`).exec(surfGLSL)![1]!);
    const white = /surfWave\.z=([^;]*);/.exec(surfVertexGLSL)![1]!;
    const asked = /if\((surfWave\.y[^{]*)\)\{/.exec(surfFragmentLiteGLSL)![1]!;
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const shown = new Function(
      ...['smoothstep', 'min', 'mix', 'height', 'seabedDepth'],
      `const vec2=(x,y)=>({x,y}), surfOuter=(height)=>{${body('float surfOuter')}};
       const power=((offshore,height,section)=>{${body('vec2 surfPower')}})(4*seabedDepth,height,1), surfWave={y:height};
       return ${asked}?${white}:0;`,
    ) as (...a: unknown[]) => number;
    const at = (height: number, depth: number) =>
      shown(smoothstep, Math.min, (a: number, b: number, t: number) => a + (b - a) * t, height, depth);
    for (const height of [0.5, 1.5, 3.1, 3.4]) {
      expect(at(height, 2)).toBeGreaterThan(0.7);
      // No step along a depth line, and nothing left where the vertices stop.
      for (let depth = 2; depth < 29; depth += 0.1)
        expect(Math.abs(at(height, depth) - at(height, depth + 0.1))).toBeLessThan(0.05);
      expect(at(height, 28.9)).toBeLessThan(0.01);
    }
    expect(at(3.1, 22.5)).toBeGreaterThan(0.6);
  });

  it('sound the chart for each pixel on High only', () => {
    expect(surfFragmentGLSL.match(/depthAt\(/g)).toHaveLength(1);
    expect(surfFragmentLiteGLSL).not.toMatch(/depthAt\(|texture|texelFetch/);
  });
});

describe('openness of the coast', () => {
  const bounds = { minX: 0, minZ: 0, maxX: 1024, maxZ: 1024 };
  // Land west of x = 300, with a basin behind a narrow mouth.
  const depth = (x: number, z: number) => {
    if (x > 300) return (x - 300) / 4;
    return x > 200 && x < 280 && z > 440 && z < 560 ? 4 : -5;
  };
  const atlas = new PhaseAtlas(bounds, depth, 129);

  it('is full on a straight beach and near zero in a basin', () => {
    expect(atlas.coastal).toBe(true);
    expect(atlas.openAt(312, 300)).toBeGreaterThan(0.9);
    expect(atlas.openAt(240, 500)).toBeLessThan(0.05);
    expect(atlas.openAt(-50, 300)).toBe(0);
  });

  it('drops in front of a quay and is skipped where the sea is deep', () => {
    const berth = new PhaseAtlas(bounds, depth, 129, undefined, (x, z) =>
      Math.hypot(x - 312, z - 300) < 60 ? 0.25 : 1,
    );
    expect(berth.openAt(312, 300)).toBeCloseTo(0.25 * atlas.openAt(312, 300), 6);
    expect(berth.openAt(312, 700)).toBe(atlas.openAt(312, 700));
    expect(new PhaseAtlas(bounds, () => 60, 33).coastal).toBe(false);
  });
});
