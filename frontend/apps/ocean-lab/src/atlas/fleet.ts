import fleet from '@shared/data/world/mediterranean/merchants.json';

const { prefixes, emblems, names, piratePrefixes, pirateEmblems, companies } = fleet;
export type Faction = 'Merchants' | 'Pirates';

// Mirror MerchantFleet. The company follows the vessel through admin renames and reassignments.
// Every fourth built-in slot trades at the public stalls. The black flags use other slots.
export function company(id: number) {
  // Stagger the crew rotation each quarter of the lane to vary rigs on parallel passages.
  const slot = (id - 1) % 128;
  const index = (id - 1 - 4 * Math.floor(slot / 32)) % companies.length;
  const entry = companies[index]!;
  return id >= 1000000 && entry.faction === 'Pirates' ? companies[index - 1]! : entry;
}

// Other ships in the same service have newer or more sun-bleached canvas. Stable across port calls.
export function sailDye(id: number, dye: readonly number[]): readonly [number, number, number] {
  const fade = ((id * 17) % 23) / 22;
  const shade = (pigment: number) => pigment * (0.72 - 0.12 * fade) + 0.4 * fade;
  return [shade(dye[0]!), shade(dye[1]!), shade(dye[2]!)];
}

export function registerName(route: number, slot: number, home: string, faction: Faction) {
  if (faction === 'Pirates') {
    const n = pirateEmblems.length;
    const code = (route * 21 + Math.floor(slot / 4) * 73) % (piratePrefixes.length * n);
    return piratePrefixes[Math.floor(code / n)] + ' ' + pirateEmblems[code % n] + ' of ' + home;
  }
  const pairs = prefixes.length * emblems.length;
  const code = (route * 21 + slot * 73) % (pairs + names.length);
  const mark =
    code < pairs
      ? prefixes[Math.floor(code / emblems.length)] + ' ' + emblems[code % emblems.length]
      : names[code - pairs];
  return mark + ' of ' + home;
}
