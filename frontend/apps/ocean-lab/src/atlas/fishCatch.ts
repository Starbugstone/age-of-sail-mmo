import { commodities, offshoreCatches } from '@shared/data/economy/commodities.json';
import type { GroundKind } from './fishing';

const crate = commodities.find((c) => c.id === 'fresh-fish')!;
export const catches = { reef: { id: crate.id, name: crate.name, bonusMinor: 0 }, ...offshoreCatches };
export const offshoreCargo = Object.values(offshoreCatches).map((c) => ({ ...crate, ...c }));
const bonuses = new Map(offshoreCargo.map((c) => [c.id, c.bonusMinor]));

export function stockId(id: string) {
  return bonuses.has(id) ? crate.id : id;
}
export function catchBonus(id: string) {
  return bonuses.get(id) ?? 0;
}
export function catchLabel(kind: GroundKind) {
  const { name, bonusMinor } = catches[kind];
  return bonusMinor ? name + ' · +' + (bonusMinor / 100).toFixed(2) + ' silver per crate' : name;
}
