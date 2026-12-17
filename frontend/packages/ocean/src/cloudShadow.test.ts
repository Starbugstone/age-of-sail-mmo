import { describe, expect, it } from 'vitest';
import type { EnvironmentState, SeaStateId } from '@aos/contracts';
import look from '@shared/data/ocean/cloud-shadow.json';
import sky from '@shared/data/ocean/sky.json';
import { CloudDrift, deckPoint } from './cloudDrift';
import {
  cloudShade,
  cloudShadowEdge,
  cloudShadowGLSL,
  CloudShadows,
  cloudShadowStrength,
  deckLift,
  shadowDeckPoint,
  shadowRange,
  shadowReach,
  shadowTileUV,
} from './cloudShadow';
import { solarDirection } from './sky';
import { waterFragment, waterVertex } from './waterShader';
import { MarineClimate } from './weather';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

const H = sky.drift.deckHeightM;
const knots = (kn: number) => kn * 0.514444;

/** Unit direction toward a point `elevationDeg` above the horizon at `bearingDeg` clockwise from north. */
function direction(elevationDeg: number, bearingDeg: number) {
  const e = (elevationDeg * Math.PI) / 180,
    b = (bearingDeg * Math.PI) / 180;
  return { x: Math.cos(e) * Math.sin(b), y: Math.sin(e), z: Math.cos(e) * Math.cos(b) };
}

/**
 * Where the sunlight through the cloud seen along `d` from the ship meets ground `height` deck
 * heights above the sea: plain geometry, independent of the shader's lookup.
 */
function shadowOf(d: { x: number; y: number; z: number }, sun: { x: number; y: number; z: number }, height = 0) {
  const p = deckPoint(d);
  const up = deckLift(p);
  const fall = (up - height) / sun.y;
  return { cloud: p, ground: { x: p.x - sun.x * fall, z: p.z - sun.z * fall } };
}

const P = sky.deck.tilePeriod;
/** A number as the shaders write it: GLSL has no implicit float from an integer literal. */
const literal = (x: number) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
const fract = (x: number) => x - Math.floor(x);
/** Metres between two places on the repeating shadow tile, the short way round. */
function onTile(a: { u: number; v: number }, b: { u: number; v: number }) {
  const wrap = (d: number) => Math.abs(fract(d + 0.5) - 0.5);
  return Math.hypot(wrap(a.u - b.u), wrap(a.v - b.v)) * P * H;
}

function weather(seaState: SeaStateId, windKn: number) {
  const env: EnvironmentState = { seaState, timeOfDayHours: 14, wind: { fromRad: 0, speedMs: knots(windKn) } };
  return new MarineClimate(env).weather;
}

/** One preset's source: resolves the #ifdef forms the water shader uses. */
function preset(source: string, defines: readonly string[]) {
  const stack: { active: boolean; taken: boolean }[] = [];
  const live = () => stack.every((frame) => frame.active);
  const out: string[] = [];
  for (const line of source.split('\n')) {
    const directive = /^\s*#(ifdef|ifndef|elif|else|endif)\b\s*(.*)$/.exec(line);
    if (!directive) {
      if (live()) out.push(line);
      continue;
    }
    const [, kind, rest] = directive;
    if (kind === 'ifdef' || kind === 'ifndef') {
      const active = defines.includes(rest!.trim()) === (kind === 'ifdef');
      stack.push({ active, taken: active });
    } else if (kind === 'endif') stack.pop();
    else {
      const frame = stack[stack.length - 1]!;
      const name = /^defined\((\w+)\)$/.exec(rest!.trim())?.[1];
      const active = !frame.taken && (kind === 'else' || defines.includes(name!));
      frame.active = active;
      frame.taken ||= active;
    }
  }
  return out.join('\n');
}

describe('where a cloud throws its shadow', () => {
  const suns = [direction(72, 180), direction(48, 250), direction(33, 110)];

  it('shades the sea under the cloud a sailor sees in the sky', () => {
    for (const sun of suns) {
      const reach = shadowReach(sun);
      for (const elevation of [24, 40, 62, 85])
        for (const bearing of [0, 77, 160, 251, 330]) {
          const { cloud, ground } = shadowOf(direction(elevation, bearing), sun);
          const found = shadowDeckPoint(ground, 0, reach);
          // Within 30 m of the cloud on a deck 1500 m up: far inside the softness of a shadow.
          expect(Math.hypot(found.x - cloud.x, found.z - cloud.z) * H).toBeLessThan(30);
        }
    }
  });

  it('shades a hillside nearer its cloud than the sea below it', () => {
    const sun = direction(48, 250);
    const reach = shadowReach(sun);
    const d = direction(55, 40);
    const sea = shadowOf(d, sun);
    const hill = shadowOf(d, sun, 600 / H);
    const found = shadowDeckPoint(hill.ground, 600 / H, reach);
    expect(Math.hypot(found.x - hill.cloud.x, found.z - hill.cloud.z) * H).toBeLessThan(30);
    const offset = (g: { x: number; z: number }) => Math.hypot(g.x - sea.cloud.x, g.z - sea.cloud.z);
    expect(offset(hill.ground)).toBeLessThan(offset(sea.ground));
    // Ground above the deck is in the cloud: no offset, and no reading from behind the sun.
    const summit = shadowDeckPoint({ x: 0.4, z: -0.2 }, 1.3, reach);
    expect(summit).toEqual({ x: 0.4, z: -0.2 });
  });

  it('falls away from the sun, and a low sun cannot throw it out of the deck', () => {
    const noon = shadowReach(direction(60, 180));
    // Sun in the south: the cloud stands south of its shadow.
    expect(noon.z).toBeLessThan(0);
    expect(Math.abs(noon.x)).toBeLessThan(1e-9);
    expect(Math.hypot(noon.x, noon.z)).toBeCloseTo(1 / Math.tan((60 * Math.PI) / 180), 9);
    for (const elevation of [12, 4, 0.5, 0, -3]) {
      const low = shadowReach(direction(elevation, 270));
      expect(Math.hypot(low.x, low.z)).toBeLessThanOrEqual(look.sun.maxReach + 1e-9);
      expect(low.x).toBeLessThan(0);
    }
  });

  it('lays the deck out flat on the tile: east right, north up, one period across', () => {
    // The atlas zenith, straight above the ship before any drift, is the middle of the tile.
    expect(shadowTileUV({ x: 0, z: 0 })).toEqual({ u: 0.5, v: 0.5 });
    const east = shadowTileUV({ x: 0.5, z: 0 }),
      north = shadowTileUV({ x: 0, z: 0.5 });
    expect(east.u).toBeGreaterThan(0.5);
    expect(east.v).toBe(0.5);
    expect(north.v).toBeGreaterThan(0.5);
    expect(north.u).toBe(0.5);
    // One tile period further on the deck repeats, and so does the tile.
    for (const p of [
      { x: 0.3, z: -0.2 },
      { x: -1.4, z: 0.9 },
      { x: 2.6, z: 3.1 },
    ]) {
      const here = shadowTileUV(p);
      expect(onTile(here, shadowTileUV({ x: p.x + P, z: p.z - 2 * P }))).toBeLessThan(1e-6);
      expect(onTile(here, shadowTileUV({ x: p.x + 0.1, z: p.z }))).toBeCloseTo(0.1 * H, 6);
    }
  });
});

describe('shadows under the drifting deck', () => {
  it('reads the same cloud as the dome in both of its views while the deck drifts', () => {
    const drift = new CloudDrift();
    const sun = direction(48, 250);
    const reach = shadowReach(sun);
    let fading = 0;
    for (let t = 0; t <= 900; t += 7.5) {
      drift.advance(t, 0.9, 14);
      if (drift.blend > 0 && drift.blend < 1) fading++;
      const s = drift.shift;
      const views = [
        { x: s.x, z: s.y },
        { x: s.z, z: s.w },
      ];
      for (const d of [direction(70, 20), direction(38, 200), direction(52, 305)]) {
        const { cloud, ground } = shadowOf(d, sun);
        const above = shadowDeckPoint(ground, 0, reach);
        const read = views.map((shift) => shadowTileUV({ x: above.x - shift.x, z: above.z - shift.z }));
        for (const [i, shift] of views.entries()) {
          // The dome: the view ray's deck point less the drift (deckAt() in sky.ts).
          const dome = shadowTileUV({ x: cloud.x - shift.x, z: cloud.z - shift.z });
          // The shadow: the same drift taken from the deck point above the shaded sea.
          expect(onTile(read[i]!, dome)).toBeLessThan(30);
        }
        // The two views differ by whole tiles, so one lookup serves both while the dome fades.
        expect(onTile(read[0]!, read[1]!)).toBeLessThan(1e-6);
      }
    }
    expect(fading).toBeGreaterThan(0);
  });

  it('crosses the sea at the speed and heading of the clouds', () => {
    const drift = new CloudDrift();
    const reach = shadowReach(direction(60, 180));
    const fromRad = 0.5,
      windMs = 8,
      seconds = 20;
    drift.advance(0, fromRad, windMs);
    const before = { ...drift.shift };
    drift.advance(seconds, fromRad, windMs);
    const moved = { x: drift.shift.x - before.x, z: drift.shift.y - before.y };
    expect(Math.hypot(moved.x, moved.z) * H).toBeCloseTo(windMs * sky.drift.speedFactor * seconds, 6);
    expect(Math.atan2(moved.x, moved.z)).toBeCloseTo(CloudDrift.heading(fromRad) - 2 * Math.PI, 6);
    // The sea that was shaded by a cloud is shaded by the same cloud after moving with the deck.
    const ground = { x: 0.6, z: -0.3 };
    const was = shadowDeckPoint(ground, 0, reach);
    const now = shadowDeckPoint({ x: ground.x + moved.x, z: ground.z + moved.z }, 0, reach);
    expect(now.x - drift.shift.x).toBeCloseTo(was.x - before.x, 3);
    expect(now.z - drift.shift.y).toBeCloseTo(was.z - before.y, 3);
  });

  it('holds still with the clouds under reduced motion', () => {
    const drift = new CloudDrift();
    drift.advance(0, 0, 10);
    drift.advance(5, 0, 10);
    const held = { ...drift.shift };
    drift.advance(60, 0, 10, true);
    expect(drift.shift).toEqual(held);
  });
});

describe('strength of the cloud shadows', () => {
  const noon = new Vector3();
  solarDirection(13, noon);

  it('is full on a clear day and zero at night, in a storm and at a low sun', () => {
    const breeze = weather('breeze', 13);
    const calm = weather('calm', 6);
    expect(cloudShadowStrength(1, breeze.overcast, noon.y)).toBe(1);
    expect(cloudShadowStrength(1, calm.overcast, noon.y)).toBe(1);
    const storm = weather('storm', 40);
    expect(cloudShadowStrength(1, storm.overcast, noon.y)).toBe(0);
    expect(cloudShadowStrength(0, breeze.overcast, noon.y)).toBe(0);
    expect(cloudShadowStrength(0, breeze.overcast, -0.4)).toBe(0);
    // A rough sea's half-closed sky keeps a fainter shadow.
    const rough = weather('rough', 24);
    const faint = cloudShadowStrength(1, rough.overcast, noon.y);
    expect(faint).toBeGreaterThan(0.1);
    expect(faint).toBeLessThan(0.6);
    // The lab's sunset shots (hour 18.5 and later) and its night shot have none.
    for (const hour of [18.5, 18.6, 18.8, 23, 2]) {
      const sun = new Vector3();
      solarDirection(hour, sun);
      expect(cloudShadowStrength(1, breeze.overcast, sun.y), `hour ${hour}`).toBe(0);
    }
  });

  it('stays within 0 to 1 and changes smoothly with the sky and the sun', () => {
    let last = [0, 0, 0];
    for (let i = 0; i <= 200; i++) {
      const u = i / 200;
      const now = [cloudShadowStrength(u, 0.08, 0.8), cloudShadowStrength(1, u, 0.8), cloudShadowStrength(1, 0.08, u)];
      for (const [k, value] of now.entries()) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
        if (i > 0) expect(Math.abs(value - last[k]!)).toBeLessThan(0.05);
      }
      last = now;
    }
    expect(cloudShadowStrength(1.3, 0, 0.9)).toBe(1);
    expect(cloudShadowStrength(-0.2, 0, 0.9)).toBe(0);
  });

  it('shades more of the sea as the cloud cover grows, most under the thickest cloud', () => {
    const thin = cloudShadowEdge(weather('calm', 6).cloudCover, 0.03);
    const broken = cloudShadowEdge(weather('breeze', 13).cloudCover, 0.08);
    expect(broken.from).toBeLessThan(thin.from);
    for (const edge of [thin, broken, cloudShadowEdge(2, 0.6), cloudShadowEdge(-0.75, 0)]) {
      expect(edge.to).toBeGreaterThan(edge.from);
      let last = 0;
      for (let density = 0; density <= 1; density += 0.02) {
        const shade = cloudShade(density, edge);
        expect(shade).toBeGreaterThanOrEqual(last);
        last = shade;
      }
    }
    // Clear sky between the clouds is never shaded, and a thick cloud shades fully.
    expect(cloudShade(0.2, broken)).toBe(0);
    expect(cloudShade(0.95, broken)).toBe(1);
  });

  it('leaves the water round the ship in the sun and fades out before the deck ends', () => {
    const { clearFromDeck, clearToDeck, fadeFromDeck, fadeToDeck } = look.range;
    expect(clearToDeck).toBeGreaterThan(clearFromDeck);
    expect(fadeFromDeck).toBeGreaterThan(clearToDeck);
    expect(fadeToDeck).toBeGreaterThan(fadeFromDeck);
    // The ship is not shaded, so neither is the water it sails on.
    expect(shadowRange(0)).toBe(0);
    expect(shadowRange(clearFromDeck)).toBe(0);
    expect(shadowRange(clearToDeck)).toBe(1);
    expect(shadowRange(fadeFromDeck)).toBe(1);
    expect(shadowRange(fadeToDeck)).toBe(0);
    expect(shadowRange(40)).toBe(0);
    let last = 0;
    for (let distance = 0; distance <= fadeToDeck + 1; distance += 0.01) {
      const kept = shadowRange(distance);
      expect(kept).toBeGreaterThanOrEqual(0);
      expect(kept).toBeLessThanOrEqual(1);
      expect(Math.abs(kept - last)).toBeLessThan(0.06);
      last = kept;
    }
    // The shader fades with the same four distances and skips its lookup outside them.
    expect(cloudShadowGLSL).toContain(`float kept=smoothstep(${literal(clearFromDeck)},${literal(clearToDeck)},span)`);
    expect(cloudShadowGLSL).toContain(`*(1.-smoothstep(${literal(fadeFromDeck)},${literal(fadeToDeck)},span));`);
    expect(cloudShadowGLSL).toContain('if(kept<=0.) return 0.;');
    expect(cloudShadowGLSL).toContain('return shadow.z*kept*smoothstep(edge.x,edge.y,density);');
  });

  it('publishes one reading a frame for the sea and the land', () => {
    const shadows = new CloudShadows();
    const breeze = weather('breeze', 13);
    shadows.update(120, -40, noon, 1, breeze.overcast, breeze.cloudCover);
    expect(shadows.anchor).toEqual({ x: 120, y: -40 });
    expect(shadows.params.z).toBe(1);
    expect(shadows.params.w).toBeCloseTo(1 / H, 12);
    const reach = shadowReach(noon);
    expect([shadows.params.x, shadows.params.y]).toEqual([reach.x, reach.z]);
    const edge = cloudShadowEdge(breeze.cloudCover, breeze.overcast);
    expect(shadows.edge).toEqual({ x: edge.from, y: edge.to });
    // Night: the strength is exactly zero, and every shader skips its lookup.
    shadows.update(0, 0, noon, 0, breeze.overcast, breeze.cloudCover);
    expect(shadows.params.z).toBe(0);
  });
});

describe('cloud shadows in the water shader', () => {
  const count = (source: string, text: string) => source.split(text).length - 1;

  it('uses the measured deck, one lookup of the tile and the shades from the data', () => {
    expect(cloudShadowGLSL).toContain(`const float shadowDeckCurve=${sky.deck.curve};`);
    expect(count(cloudShadowGLSL, `textureLod(cloudShadowMap,(deck-shift)/${P}+.5,0.).r`)).toBe(1);
    expect(count(cloudShadowGLSL, 'texture')).toBe(1);
    expect(look.tile.size).toBeGreaterThanOrEqual(32);
    expect(look.tile.softM).toBeGreaterThan(0);
    expect(waterFragment).toContain(`sunVisible*=1.-${look.sea.direct}*cloudDim;`);
    expect(waterFragment).toContain(`deep*=mix(vec3(1.),vec3(${look.sea.body.join(',')}),cloudDim);`);
    expect(waterFragment).toContain(`reflected*=1.-${look.sea.sky}*cloudDim;`);
  });

  it('looks the shadow up once a vertex on Medium, at the pixel on High and never on Low', () => {
    const lookup = '?cloudShade(';
    const medium = ['WATER_MEDIUM'],
      high = ['WATER_HIGH'],
      low = ['WATER_LOW'];
    expect(count(preset(waterVertex, medium), lookup)).toBe(1);
    expect(count(preset(waterFragment, medium), lookup)).toBe(0);
    expect(preset(waterFragment, medium)).not.toContain('cloudShadowMap');
    expect(preset(waterVertex, high)).not.toContain('cloudShadowMap');
    expect(preset(waterFragment, medium)).toContain('varying float mediumHaze,cloudDim;');
    expect(count(preset(waterVertex, high), lookup)).toBe(0);
    expect(count(preset(waterFragment, high), lookup)).toBe(1);
    for (const stage of [waterVertex, waterFragment]) {
      expect(count(preset(stage, low), lookup)).toBe(0);
      expect(preset(stage, low)).not.toContain('cloudShadowMap');
    }
    expect(preset(waterFragment, low)).toContain('const float cloudDim=0.;');
    // The lookup is skipped whenever the strength is zero: night, storm and a low sun.
    for (const stage of [preset(waterVertex, medium), preset(waterFragment, high)])
      expect(stage).toMatch(/cloudDim=cloudShadow\.z>0\.\?cloudShade\(/);
  });

  it('keeps the reflected clouds in a shadow and takes only the sunlight', () => {
    expect(waterFragment).toContain('vec3 reflected=waterSky(mirror,hazeColor,skyOpen,dist);');
    expect(waterFragment).toMatch(/float skyOpen=sunVisible;/);
  });
});
