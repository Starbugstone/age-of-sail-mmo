import type { MarketGood } from '../port/district';
import type { Stage } from './crisis/crisisRules';
import shipping from '@shared/data/world/mediterranean/shipping.json';
import corsairs from '@shared/data/world/mediterranean/corsairs.json';
import { districts } from '../port/district';
import { timetable, type Faction } from './fleet';
import { landmarks, randomFor, terraceRise, townForm, townPalette } from './townForm';
import { districtExtent } from './townStyles';
import type { Town } from './chart';

export { landmarks, randomFor };

// Ports on a patrol route fly a lookout pennant. It describes traffic on the
// route, independent of ships currently in sight or the captain's standing.
const patrolPorts = new Set(corsairs.flatMap((id) => timetable(shipping.routes[id]!).map((s) => s.port)));

export function townCode(town: Town) {
  const profile = districts.ports[town.id];
  const { streets, region, style, harbour, slope } = townForm(town);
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
  const { streets, rank, style } = code;
  const profile = districts.ports[town.id];
  const palette = townPalette(town, style);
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
  const rise = terraceRise(code);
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

/** `wares`: what the counters show ashore, the town's own produce first. `trouble`: the stage of its crisis. */
export type Plan = ReturnType<typeof townPlan> & { wares?: MarketGood[]; trouble?: Stage };
export type House = Plan['houses'][number];
