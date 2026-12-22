import { expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import { manners, regionalStyle } from './regions';
import { styles } from './townStyles';

// Two ports are called Tripoli: the greater one is meant.
const styleNamed = (name: string) =>
  regionalStyle(atlas.towns.filter((t) => t.name === name).sort((a, b) => a.rank - b.rank)[0]!);

it('gives each shore the building tradition of its region', () => {
  const homes = {
    Venice: 'venetian',
    Genoa: 'ligurian',
    Bastia: 'ligurian',
    Marseille: 'provencal',
    Nice: 'provencal',
    Barcelona: 'catalan',
    Palma: 'catalan',
    Málaga: 'andalusian',
    Naples: 'tyrrhenian',
    Palermo: 'sicilian',
    Valletta: 'maltese',
    Dubrovnik: 'dalmatian',
    Mykonos: 'aegean',
    'Athens (Piraeus)': 'hellenic',
    Thessaloniki: 'ottoman',
    Istanbul: 'ottoman',
    Beirut: 'levantine',
    Algiers: 'maghrebi',
    'Tunis (La Goulette)': 'tunisian',
    Tripoli: 'tunisian',
    Alexandria: 'egyptian',
  };
  for (const [name, style] of Object.entries(homes)) expect(styleNamed(name), name).toBe(style);
});

it('builds in every style somewhere, each with its own colours and habits', () => {
  const used = new Set(atlas.towns.map(regionalStyle));
  expect([...used].sort()).toEqual(Object.keys(styles).sort());
  expect(Object.keys(manners).sort()).toEqual(Object.keys(styles).sort());
  const looks = Object.values(styles).map((p) => [p.plaster, p.tiles, p.shutter].flat().join());
  expect(new Set(looks).size).toBe(looks.length);
});
