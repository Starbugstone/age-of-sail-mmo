import type { Style } from '../port/district';

/**
 * How each shore of the Mediterranean builds: the style of a town from its country and place
 * on the chart, and the habits that follow from the style. Colours live in `townStyles.ts`.
 * Nothing draws by the name of a style: add a trait here instead.
 */
export interface Manner {
  /** Chapels, churches and mills are limewashed white. */
  lime: boolean;
  /** Corner towers of the town wall. */
  bastion: 'square' | 'round';
  /** Windmills of the open country: cloth jibs in the east, latticed sails in the west. */
  mill?: 'jib' | 'lattice';
  /** Quays laid in long slabs with a diagonal rib, as in Venice and her ports. */
  slabbedQuay?: boolean;
  /** Dry country behind the town: low bare ridges instead of green hills. */
  arid?: boolean;
}

export const manners: Record<Style, Manner> = {
  venetian: { lime: false, bastion: 'square', slabbedQuay: true },
  ligurian: { lime: false, bastion: 'round' },
  provencal: { lime: false, bastion: 'round', mill: 'lattice' },
  catalan: { lime: false, bastion: 'round', mill: 'lattice' },
  andalusian: { lime: true, bastion: 'square', mill: 'lattice' },
  tyrrhenian: { lime: false, bastion: 'round', mill: 'lattice' },
  sicilian: { lime: false, bastion: 'round', mill: 'lattice' },
  maltese: { lime: false, bastion: 'square', mill: 'lattice', arid: true },
  dalmatian: { lime: false, bastion: 'round', slabbedQuay: true },
  aegean: { lime: true, bastion: 'square', mill: 'jib', arid: true },
  hellenic: { lime: false, bastion: 'round', mill: 'jib' },
  ottoman: { lime: false, bastion: 'round', mill: 'jib' },
  levantine: { lime: false, bastion: 'square' },
  maghrebi: { lime: true, bastion: 'square' },
  tunisian: { lime: true, bastion: 'square', arid: true },
  egyptian: { lime: true, bastion: 'square', arid: true },
};

/** Whose bells or calls to prayer a town wakes to: it decides the parish buildings. */
export type Faith = 'latin' | 'greek' | 'sunni';

export function faithOf(country: string): Faith {
  if (country === 'GR' || country === 'CY' || country === 'GB') return 'greek';
  return ['MA', 'DZ', 'TN', 'LY', 'EG', 'PS', 'LB', 'SY', 'TR', 'AL'].includes(country) ? 'sunni' : 'latin';
}

/** The building tradition around a place. Borders are drawn by eye from the old regions,
 * not from today's provinces. */
export function regionalStyle({ country, lat, lon }: { country: string; lat: number; lon: number }): Style {
  switch (country) {
    case 'ES':
      return lat > 38.2 && lon > -0.75 ? 'catalan' : 'andalusian';
    case 'GI':
      return 'andalusian';
    case 'FR':
      // Corsica was Genoese for five centuries.
      return lon > 8.3 ? 'ligurian' : 'provencal';
    case 'MC':
      return 'ligurian';
    case 'IT':
      if (lat < 38.4 && lon < 15.72) return 'sicilian';
      if (lat > 43.4) return lon < 10.7 ? 'ligurian' : 'venetian';
      return 'tyrrhenian';
    case 'MT':
      return 'maltese';
    case 'SI':
      return 'venetian';
    case 'HR':
    case 'BA':
    case 'ME':
      return 'dalmatian';
    case 'GR':
      if (lat > 39.9 && lon > 22.5) return 'ottoman';
      // The Cyclades and the small islands east of them.
      return lon > 24.2 && lat > 35.9 && lat < 38 && lon < 27.6 ? 'aegean' : 'hellenic';
    case 'TR':
    case 'AL':
      return 'ottoman';
    case 'MA':
    case 'DZ':
      return 'maghrebi';
    case 'TN':
      return 'tunisian';
    case 'LY':
      return lon < 16 ? 'tunisian' : 'egyptian';
    case 'EG':
      return 'egyptian';
    default:
      return 'levantine';
  }
}
