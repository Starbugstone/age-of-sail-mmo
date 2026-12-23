import rules from '@shared/data/ships/guns.json';
import { cargoCapacityKg } from '@shared/data/ships/hero-merchant.json';

export const brigBattery = rules.hulls['hero-merchant'];
export const calibres = ['4', '6'] as const;
export type Calibre = (typeof calibres)[number];
export type GunPair = `gun-${Calibre}-${1 | 2 | 3 | 4}`;
const stations = [1, 2, 3, 4] as const;
export const pairs = stations.flatMap((station) =>
  calibres.map((calibre) => {
    const id = `gun-${calibre}-${station}` as const;
    const gun = rules.guns[calibre];
    return { id, station, gun, price: 2 * gun.priceMinor, crew: 2 * gun.crew, massKg: 2 * gun.massKg };
  }),
);
type Pair = (typeof pairs)[number];
const definitions = new Map<string, Pair>(pairs.map((pair) => [pair.id, pair]));
export function gunPairs(refits: readonly string[]) {
  return refits.filter((id) => definitions.has(id)).length;
}
export function armamentKg(refits: readonly string[] = []) {
  return refits.reduce((total, id) => total + (definitions.get(id)?.massKg ?? 0), 0);
}
export function gunCrew(refits: readonly string[]) {
  return refits.reduce((total, id) => total + (definitions.get(id)?.crew ?? 0), 0);
}
/** Hold left for cargo under the guns and what the officers brought (company/companyRules.ts). */
export function availableKg(manifest: { refits?: readonly string[]; berthKg?: number }) {
  return cargoCapacityKg - armamentKg(manifest.refits) - (manifest.berthKg ?? 0);
}
export function fittingProblem(refits: readonly string[], cargoKg: number, id: string) {
  const pair = definitions.get(id);
  if (!pair) return '';
  if (pair.station !== gunPairs(refits) + 1 || pair.station > brigBattery.slotsPerSide)
    return 'Gun station unavailable.';
  if (gunCrew(refits) + pair.crew > brigBattery.gunCrew) return 'Not enough gunners for this pair.';
  if (cargoKg + armamentKg(refits) + pair.massKg > cargoCapacityKg) return 'Unload cargo to make room for this pair.';
  return '';
}
