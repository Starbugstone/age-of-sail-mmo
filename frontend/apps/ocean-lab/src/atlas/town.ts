import type { Vec2 } from '@aos/contracts';
import type { Town } from './chart';
export const landmarks: Record<string, { mesh: string; name: string }> = {
  'gn-264371': { mesh: 'parthenon', name: 'Parthenon' },
  'gn-255274': { mesh: 'parthenon', name: 'Acropolis of Athens' },
  'gn-361058': { mesh: 'qaitbay', name: 'Citadel of Qaitbay' },
  'gn-3176219': { mesh: 'lanterna', name: 'Lanterna' },
  'gn-745044': { mesh: 'sophia', name: 'Hagia Sophia' },
  'gn-3164603': { mesh: 'campanile', name: 'St Mark’s Campanile' },
  'gn-3170647': { mesh: 'pisa', name: 'Leaning Tower' },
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

export function randomFor(id: string) {
  let seed = Number(id.slice(3));
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
export function townPlan(town: Town) {
  const random = randomFor(town.id);
  const houses: {
    x: number;
    z: number;
    width: number;
    depth: number;
    height: number;
    paint: number;
    awning: boolean;
  }[] = [];
  const terrace = ['MA', 'TN', 'LY', 'EG', 'IL', 'PS', 'DZ', 'LB', 'SY'].includes(town.country);
  const palette = terrace
    ? [0xffe6ba, 0xe9c69d, 0xf5dfc2, 0xdfb57b]
    : [0xd58c62, 0xeda856, 0xf6e3c3, 0xe5c994, 0xd4b68c];
  const square = 1 + Math.floor(random() * 2);
  const quay = 6 + random() * 5;
  const rows = 3 + Math.floor(random() * 2);
  let z = quay;
  for (let row = 0; row < rows; row++) {
    const depth = 4 + random() * 3;
    const lane = 2.6 + random() * 2;
    for (const side of [-1, 1]) {
      let start = lane + random() * 2 + (row === square ? 7 : 0);
      while (start < 30) {
        const width = 5 + random() * 4;
        houses.push({
          x: side * (start + width / 2),
          z,
          width,
          depth,
          height: 5 + random() * 3.5,
          paint: palette[Math.floor(random() * palette.length)]!,
          awning: random() < 0.38,
        });
        start += width + (random() > 0.52 ? 3 + random() * 3 : 0.18);
      }
    }
    z += depth + 4 + random() * 3;
  }
  return { houses, quay, terrace, plaza: z, jetty: random() * 38 - 19, landmark: landmarks[town.id] };
}
export type Plan = ReturnType<typeof townPlan>;
export function canWalk(plan: Plan, p: Vec2) {
  return (
    Math.abs(p.x) < 31 &&
    p.z > 0 &&
    p.z < plan.plaza &&
    !plan.houses.some(
      (h) =>
        Math.abs(p.x - h.x) < h.width / 2 + 0.48 && p.z > h.z - (h.awning ? 1.95 : 0.65) && p.z < h.z + h.depth + 0.5,
    )
  );
}
