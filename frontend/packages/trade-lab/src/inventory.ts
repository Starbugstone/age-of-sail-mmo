import type { Commodity, TradeLabData } from './data';
import { checkDock, holdSpaceUnits, withUnits, type Refusal, type ShipReading, type TradeLabSave } from './rules';

type Inventory = TradeLabSave['hold'];
export interface TransferRequest {
  readonly direction: 'deposit' | 'withdraw';
  readonly commodityId: string;
  readonly quantity: number;
}

/** Saves keep totals. Market orders, catches and transfers always pack partial stacks first. */
export function occupiedSlots(data: TradeLabData, inventory: Inventory): number {
  return data.commodities.reduce((n, c) => n + Math.ceil((inventory[c.id] ?? 0) / c.stackLimit), 0);
}

export function storeSpace(data: TradeLabData, inventory: Inventory, c: Commodity): number {
  const partial = (inventory[c.id] ?? 0) % c.stackLimit;
  return (data.entrepotSlots - occupiedSlots(data, inventory)) * c.stackLimit + (partial ? c.stackLimit - partial : 0);
}

export function inventoryStacks(data: TradeLabData, inventory: Inventory) {
  const stacks: { item: Commodity; count: number; index: number }[] = [];
  for (const item of data.commodities) {
    const total = inventory[item.id] ?? 0;
    for (let offset = 0; offset < total; offset += item.stackLimit) {
      stacks.push({ item, count: Math.min(item.stackLimit, total - offset), index: offset / item.stackLimit });
    }
  }
  return stacks;
}

export function transferCargo(
  data: TradeLabData,
  save: TradeLabSave,
  req: TransferRequest,
  ship: ShipReading,
  capacityKg: number,
): { ok: true; save: TradeLabSave; message: string } | Refusal {
  if (!save.dockedAt) return { ok: false, reason: 'Dock to use your entrepôt.' };
  const dock = checkDock(data, ship, save.dockedAt);
  if (!dock.ok) return dock;
  const { direction, commodityId: id, quantity } = req;
  const item = data.commodity(id);
  if (!item || (direction !== 'deposit' && direction !== 'withdraw')) return { ok: false, reason: 'Unknown transfer.' };
  const deposit = direction === 'deposit';
  const available = (deposit ? save.hold : save.entrepot)[id] ?? 0;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > available)
    return { ok: false, reason: 'Choose a whole number of available units.' };
  if (deposit && quantity > storeSpace(data, save.entrepot, item))
    return { ok: false, reason: 'Not enough space in the entrepôt.' };
  if (!deposit && quantity > holdSpaceUnits(data, save.hold, capacityKg, id))
    return { ok: false, reason: 'Not enough room in the hold.' };

  const delta = deposit ? quantity : -quantity;
  // Only jars bought in Velastra qualify, even after mixing oil from both ports.
  const tracked =
    id !== 'olive-oil' || save.captain.profitMinor
      ? 0
      : deposit
        ? Math.min(quantity, save.captain.oilUnits)
        : -Math.min(quantity, save.storedOilUnits);
  return {
    ok: true,
    save: {
      ...save,
      hold: withUnits(save.hold, id, -delta),
      entrepot: withUnits(save.entrepot, id, delta),
      captain: { ...save.captain, oilUnits: save.captain.oilUnits - tracked },
      storedOilUnits: save.captain.profitMinor ? 0 : save.storedOilUnits + tracked,
    },
    message: `${deposit ? 'Deposited' : 'Withdrew'} ${quantity} ${quantity === 1 ? item.unit : item.unitPlural} of ${item.name.toLowerCase()}.`,
  };
}
