import { districtFor, districts } from '../port/district';
import type { Town } from './chart';
import { regionOf } from './regionalEvents';
import { regionalStyle } from './regions';
import { styles, type Palette } from './townStyles';

// The shape of a town without its shipping: light enough for the terrain worker, which draws
// the same waterfront small and far away.

// Secondary landmarks live here. Every home port names its own in its shared profile.
export const landmarks: Record<string, { mesh: string; name: string }> = {
  'gn-3192224': { mesh: 'arena', name: 'Pula Arena' },
  'gn-2523083': { mesh: 'maniace', name: 'Castello Maniace' },
  'gn-2473493': { mesh: 'monastir', name: 'Ribat of Monastir' },
  'gn-2464915': { mesh: 'sousse', name: 'Ribat of Sousse' },
  'gn-324190': { mesh: 'kizil', name: 'Red Tower' },
  'gn-3182351': { mesh: 'nicola', name: 'Basilica of Saint Nicholas' },
};
for (const [id, port] of Object.entries(districts.ports)) {
  if (port?.landmark) landmarks[id] = port.landmark;
}

export function randomFor(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function townForm(town: Town) {
  const streets = districtFor(town.id);
  const profile = districts.ports[town.id];
  const region = regionOf(town.id);
  const style = streets.style ?? regionalStyle(town);
  const harbour =
    profile?.harbour ??
    (streets.name === 'gate' || streets.name === 'bastion'
      ? 'fortified'
      : town.rank === 4 && streets.name !== 'arsenal' && streets.name !== 'hill'
        ? 'beach'
        : 'mole');
  const slope =
    profile?.slope ??
    (harbour === 'lagoon'
      ? 'level'
      : region === 'dalmatia' || streets.name === 'steps' || streets.name === 'hill'
        ? 'steep'
        : 'rolling');
  return { streets, region, style, harbour, slope };
}

/** Metres that each terrace stands above the one below it. */
export function terraceRise({ slope, streets }: Pick<ReturnType<typeof townForm>, 'slope' | 'streets'>) {
  return slope === 'level' ? 0.64 : slope === 'rolling' ? 2.45 : streets.name === 'hill' ? 5.85 : 3.65;
}

export function townPalette(town: Town, style: ReturnType<typeof townForm>['style']): Palette {
  const paint = districts.ports[town.id]?.paint;
  if (!paint) return styles[style];
  const tint = (hex: string) => Number.parseInt(hex.slice(1), 16);
  return {
    ...styles[style],
    shutter: tint(paint.shutter),
    banner: tint(paint.banner),
    tiles: tint(paint.tiles),
    copper: tint(paint.copper),
    ...(paint.stone && { stone: tint(paint.stone) }),
    ...(paint.plaster && { plaster: paint.plaster.map(tint) }),
  };
}
