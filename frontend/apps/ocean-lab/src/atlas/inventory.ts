import { availableKg } from './armament';
import { cargoGoods, mass, type Commodity, type Manifest } from './markets';

export type Location = 'hold' | 'entrepot';
export const slotsPerPage = 18;
export type Stack = { item: Commodity; count: number; index: number };

/** A stack is a view of one total, never an item ID sent to the server. */
export function inventoryPage(items: Manifest['hold'], requested: number) {
  const lots = cargoGoods.map((item) => {
    const value = items[item.id] ?? 0;
    const units = Number.isSafeInteger(value) && value > 0 ? value : 0;
    return { item, units, slots: Math.ceil(units / item.stackLimit) };
  });
  const total = lots.reduce((sum, lot) => sum + lot.slots, 0);
  const pages = Math.max(1, Math.ceil(total / slotsPerPage));
  const page = Math.max(0, Math.min(pages - 1, Math.trunc(requested)));
  const stacks: Stack[] = [];
  let skip = page * slotsPerPage;
  for (const { item, units, slots } of lots) {
    for (let index = skip; index < slots && stacks.length < slotsPerPage; index++) {
      stacks.push({ item, index, count: Math.min(item.stackLimit, units - index * item.stackLimit) });
    }
    skip = Math.max(0, skip - slots);
  }
  return { page, pages, total, stacks };
}

export function transferLimit(cargo: Pick<Manifest, Location | 'refits'>, from: Location, item: Commodity) {
  const available = cargo[from]?.[item.id] ?? 0;
  const room = from === 'hold' ? available : Math.floor((availableKg(cargo) - mass(cargo.hold)) / item.unitMassKg);
  // CommandInput::QUANTITY_MAX applies even when light cargo fills hundreds of stacks.
  return Math.max(0, Math.min(available, room, 10_000));
}
