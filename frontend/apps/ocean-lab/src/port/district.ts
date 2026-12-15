import type { Vec2 } from '@aos/contracts';
import catalogue from '@shared/data/captain/districts.json';
import { stops, type Stop, type StreetPlan } from './paths';

export type Use = Exclude<Stop['id'], 'board'>;
export type Style = 'lagoon' | 'riviera' | 'ochre' | 'island' | 'straits' | 'courtyard' | 'adriatic';
type Civic = 'belfry' | 'tower' | 'loggia' | 'dome';
const civicNames: Record<Civic, string> = {
  belfry: 'Bell tower',
  tower: 'Watchtower',
  loggia: 'Loggia',
  dome: 'Great hall',
};
const shops: Use[] = ['market', 'inventory', 'tavern'];

export interface Plot extends Vec2 {
  width: number;
  depth: number;
  use?: Use;
}

interface Configuration {
  plan?: string;
  seed?: number;
  mirror?: boolean;
  style?: Style;
  civic?: Civic;
}

export interface District extends StreetPlan {
  id: string;
  seed: number;
  name: string;
  plots: Plot[];
  style?: Style;
  civic: Civic;
  trees: Vec2[];
  fountain: Vec2;
}

export const districts = {
  plans: catalogue.plans.map(({ plots, trees, fountain, name }) => ({
    name,
    plots: plots as Plot[],
    trees: trees as [number, number][],
    fountain: fountain as [number, number],
  })),
  ports: catalogue.ports as Record<string, Configuration | undefined>,
};

export function districtFor(id: string): District {
  const { plans, ports } = districts;
  const config = ports[id];
  const seed = config?.seed ?? Number(id.slice(3));
  const pattern = config?.plan ? plans.find((p) => p.name === config.plan) : plans[seed % plans.length];
  if (!pattern || !Number.isSafeInteger(seed) || seed < 0) throw new Error('Invalid district for ' + id);
  const mirror = config?.mirror ?? Math.floor(seed / plans.length) % 2 === 1;
  const dir = mirror ? -1 : 1;
  const civic = config?.civic ?? (['belfry', 'tower', 'loggia', 'dome'] as const)[Math.floor(seed / 17) % 4]!;
  // These counters share the same footprint and attendant clearance. Keep an
  // explicitly chosen plan's doors as authored. Vary their order elsewhere.
  const order = Math.floor(seed / (2 * plans.length));
  function service(use?: Use) {
    if (!use || config?.plan) return use;
    const i = shops.indexOf(use);
    if (i < 0) return use;
    return shops[(order + (order % 2 ? i : 2 - i)) % shops.length];
  }
  // TownWalk replays the same three integer draws per plot. Art uses a separate stream.
  let state = seed;
  const draw = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 29;
  };
  const plots = pattern.plots.map((p) => {
    const left = draw() / 4,
      right = draw() / 4,
      inset = draw() / 8;
    return {
      x: dir * (p.x + (left - right) / 2),
      z: p.z + inset,
      width: p.width - left - right,
      depth: p.depth - inset,
      use: service(p.use),
    };
  });
  const walls = plots.map(({ x, z, width, depth }) => ({
    left: x - width / 2 - 0.5,
    right: x + width / 2 + 0.5,
    front: z - 1,
    back: z + depth + 0.5,
  }));
  const destinations = stops.map((s) => {
    if (s.id === 'board') return s;
    const plot = plots.find((p) => p.use === s.id)!;
    return { ...s, label: s.id === 'chapel' ? civicNames[civic] : s.label, x: plot.x, z: plot.z - 1.75 };
  });
  const merchants = destinations
    .filter((s) => s.id !== 'board' && s.id !== 'chapel')
    .map((s) => ({ x: s.x + 0.74, z: s.z + 0.34, r: 0.54 }));
  const trees = pattern.trees.map(([x, z]) => ({ x: x * dir, z, r: 1.45 }));
  const fountain = { x: pattern.fountain[0] * dir, z: pattern.fountain[1], r: 1.65 };
  return {
    id,
    seed,
    name: pattern.name,
    style: config?.style,
    civic,
    plots,
    walls,
    merchants,
    trees,
    fountain,
    obstacles: [...merchants, ...trees, fountain],
    stops: destinations,
  };
}
