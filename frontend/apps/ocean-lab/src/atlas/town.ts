import { districtFor } from '../port/district';
import { districtExtent, localStyle, styles } from './townStyles';
import type { Town } from './chart';
export const landmarks: Record<string, { mesh: string; name: string }> = {
  'gn-255274': { mesh: 'parthenon', name: 'Acropolis of Athens' },
  'gn-361058': { mesh: 'qaitbay', name: 'Citadel of Qaitbay' },
  'gn-3176219': { mesh: 'lanterna', name: 'Lanterna' },
  'gn-745044': { mesh: 'sophia', name: 'Hagia Sophia' },
  'gn-3164603': { mesh: 'campanile', name: 'St Mark’s Campanile' },
  'gn-3192224': { mesh: 'arena', name: 'Pula Arena' },
  'gn-734077': { mesh: 'white-tower', name: 'White Tower' },
  'gn-3172394': { mesh: 'nuovo', name: 'Castel Nuovo' },
  'gn-2509954': { mesh: 'serranos', name: 'Serranos Towers' },
  'gn-400666': { mesh: 'marine-gate', name: 'Marine Gate' },
  'gn-3201047': { mesh: 'minceta', name: 'Minčeta Tower' },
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

export function randomFor(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function townPlan(town: Town) {
  const streets = districtFor(town.id);
  const style = streets.style ?? localStyle(town.country);
  const palette = styles[style];
  const random = randomFor(streets.seed ^ 0x65616c);
  const rank = town.rank;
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
  const landmark = landmarks[town.id];
  const jetty = Math.sign(houses.find((h) => h.use === 'shipyard')!.x) * 29;
  const { terraces, halfWidth } = districtExtent(rank);
  const rise = style === 'lagoon' ? 0.64 : style === 'adriatic' || streets.name === 'steps' ? 3.65 : 2.45;
  const seat = {
    x: (random() < 0.5 ? 1 : -1) * (landmark?.mesh === 'campanile' ? 11 : 4),
    z: 59,
    y: rise * 2,
    scale: rank === 1 ? 1.53 : 1.24,
  };
  return { streets, rank, houses, palette, style, jetty, terraces, halfWidth, rise, landmark, seat };
}

export type Plan = ReturnType<typeof townPlan>;
export type House = Plan['houses'][number];
