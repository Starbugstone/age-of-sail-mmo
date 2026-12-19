import shipping from '@shared/data/world/mediterranean/shipping.json';
import corsairs from '@shared/data/world/mediterranean/corsairs.json';
import { districtFor, districts } from '../port/district';
import { timetable, type Faction } from './fleet';
import { regionOf } from './regionalEvents';
import { districtExtent, localStyle, styles } from './townStyles';
import type { Town } from './chart';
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

// Ports on a patrol route fly a lookout pennant. It describes traffic on the
// route, independent of ships currently in sight or the captain's standing.
const patrolPorts = new Set(corsairs.flatMap((id) => timetable(shipping.routes[id]!).map((s) => s.port)));

export function randomFor(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function townCode(town: Town) {
  const streets = districtFor(town.id);
  const profile = districts.ports[town.id];
  const region = regionOf(town.id);
  const style = streets.style ?? (region === 'italian-adriatic' ? 'adriatic' : localStyle(town.country));
  const harbour =
    profile?.harbour ??
    (style === 'lagoon'
      ? 'lagoon'
      : streets.name === 'gate' || streets.name === 'bastion'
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
  const factions: Faction[] = patrolPorts.has(town.id) ? ['Merchants', 'Pirates'] : ['Merchants'];
  return {
    version: districts.version,
    streets,
    rank: town.rank,
    culture: town.country,
    region,
    style,
    harbour,
    slope,
    fronts: profile?.fronts,
    factions,
    landmark: landmarks[town.id],
    quay: profile?.quay,
    street: profile?.street,
    bridge: profile?.bridge,
    market: profile?.market,
  };
}

export function townPlan(town: Town) {
  const code = townCode(town);
  const { streets, rank, style, slope } = code;
  const profile = districts.ports[town.id];
  const paint = profile?.paint;
  const tint = (hex: string) => Number.parseInt(hex.slice(1), 16);
  const palette = paint
    ? {
        ...styles[style],
        shutter: tint(paint.shutter),
        banner: tint(paint.banner),
        tiles: tint(paint.tiles),
        copper: tint(paint.copper),
      }
    : styles[style];
  const random = randomFor(streets.seed ^ 0x65616c);
  const houses = streets.plots.map((plot) => {
    const civic = plot.use === 'chapel';
    const floors = 2 + Number(random() < 0.86 - 0.16 * rank) + Number(rank === 1 && random() < 0.28);
    return {
      ...plot,
      height: civic ? 7.3 : 3.1 * floors + random() * 0.9,
      paint: palette.plaster[Math.floor(random() * palette.plaster.length)]!,
      flat: civic || random() < palette.flatRoof,
      gallery: plot.use === 'market' || (civic && streets.civic === 'loggia') || (!plot.use && random() < 0.44),
      balcony: random() < 0.58,
      awning: plot.use === 'market' || plot.use === 'tavern' || (!plot.use && random() < 0.34),
      cloth: random() < 0.5 ? palette.shutter : palette.banner,
      seed: Math.floor(random() * 4294967296),
    };
  });
  const jetty = Math.sign(houses.find((h) => h.use === 'shipyard')!.x) * 29;
  const { terraces, halfWidth } = districtExtent(rank);
  const rise = slope === 'level' ? 0.64 : slope === 'rolling' ? 2.45 : streets.name === 'hill' ? 5.85 : 3.65;
  const fixed = profile?.landmark;
  const seat = {
    x: fixed?.x ?? (random() < 0.5 ? 4 : -4),
    z: fixed?.z ?? 59,
    viewY: fixed?.viewY ?? (rank === 1 ? 12 : 8),
    y: fixed?.base ?? rise * 2,
    scale: fixed?.scale ?? (rank === 1 ? 1.53 : 1.24),
    yaw: fixed?.yaw ?? 0,
  };
  return { ...code, houses, palette, jetty, terraces, halfWidth, rise, seat };
}

export type Plan = ReturnType<typeof townPlan>;
export type House = Plan['houses'][number];
