import { towns as gazetteer } from '@shared/data/world/mediterranean/atlas.json';
export const towns = [...gazetteer].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
export function normal(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}
const aliases: Record<string, string> = {
  'gn-745044': 'Constantinople Byzantium',
  'gn-311046': 'Smyrna',
  'gn-3176219': 'Genova',
  'gn-3164603': 'Venezia',
  'gn-3172394': 'Napoli',
  'gn-3174741': 'Rome Roma',
  'gn-255274': 'Athens Athina',
  'gn-2470656': 'Tunis',
  'gn-3201047': 'Ragusa',
  'gn-2523083': 'Siracusa',
  'gn-2514301': 'Maó',
  'gn-252920': 'Santorini',
  'gn-261745': 'Candia',
  'gn-2463679': 'Kerkyra',
};
const searchNames = new Map(towns.map((t) => [t.id, normal([t.name, t.country, aliases[t.id]].join(' '))]));
export function townMatches(id: string, key: string) {
  return searchNames.get(id)?.includes(key) ?? false;
}
export function findTowns(query: string) {
  const key = normal(query.trim());
  return towns
    .filter((t) => townMatches(t.id, key))
    .sort((a, b) => Number(normal(b.name).startsWith(key)) - Number(normal(a.name).startsWith(key)));
}
