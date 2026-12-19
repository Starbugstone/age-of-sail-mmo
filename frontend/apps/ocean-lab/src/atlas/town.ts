import shipping from '@shared/data/world/mediterranean/shipping.json';
import corsairs from '@shared/data/world/mediterranean/corsairs.json';
import { districtFor, districts } from '../port/district';
import { timetable, type Faction } from './fleet';
import { regionOf } from './regionalEvents';
import { districtExtent, localStyle, styles } from './townStyles';
import type { Town } from './chart';
export const landmarks: Record<string, { mesh: string; name: string }> = {
  'gn-255274': { mesh: 'parthenon', name: 'Acropolis of Athens' },
  'gn-361058': { mesh: 'qaitbay', name: 'Citadel of Qaitbay' },
  'gn-745044': { mesh: 'sophia', name: 'Hagia Sophia' },
  'gn-3192224': { mesh: 'arena', name: 'Pula Arena' },
  'gn-734077': { mesh: 'white-tower', name: 'White Tower' },
  'gn-3172394': { mesh: 'nuovo', name: 'Castel Nuovo' },
  'gn-2509954': { mesh: 'serranos', name: 'Serranos Towers' },
  'gn-400666': { mesh: 'marine-gate', name: 'Marine Gate' },
  'gn-2523083': { mesh: 'maniace', name: 'Castello Maniace' },
  'gn-2995469': { mesh: 'if', name: 'Château d’If' },
  'gn-261745': { mesh: 'koules', name: 'Koules Fortress' },
  'gn-2473493': { mesh: 'monastir', name: 'Ribat of Monastir' },
  'gn-2464915': { mesh: 'sousse', name: 'Ribat of Sousse' },
  'gn-2411585': { mesh: 'homage', name: 'Tower of Homage' },
  'gn-2514256': { mesh: 'alcazaba', name: 'Alcazaba' },
  'gn-324190': { mesh: 'kizil', name: 'Red Tower' },
  'gn-323777': { mesh: 'yivli', name: 'Yivli Minaret' },
  'gn-3190261': { mesh: 'split', name: 'Diocletian’s Palace' },
  'gn-3128760': { mesh: 'mar', name: 'Santa Maria del Mar' },
  'gn-2562305': { mesh: 'john', name: 'St John’s Co-Cathedral' },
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
  const palette = styles[style];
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
  const fixed = districts.ports[town.id]?.landmark;
  const seat = {
    x: fixed?.x ?? (random() < 0.5 ? 4 : -4),
    z: fixed?.z ?? 59,
    viewY: fixed?.viewY ?? (rank === 1 ? 12 : 8),
    y: rise * 2,
    scale: rank === 1 ? 1.53 : 1.24,
  };
  return { ...code, houses, palette, jetty, terraces, halfWidth, rise, seat };
}

export type Plan = ReturnType<typeof townPlan>;
export type House = Plan['houses'][number];
