import type { HullCondition } from '@aos/net-sync';
import rules from '@shared/data/ships/repairs.json';

export const maxHull = rules.maxHull;

/** A roster poll can arrive after a later shipyard purchase. */
export function observeHull(hullId: string, last: HullCondition | undefined, report: HullCondition) {
  const current = last?.hullId === hullId ? last : undefined;
  // The same damage can be quoted afresh: a carpenter came aboard or went ashore.
  const known = current && report.revision <= current.revision;
  if (
    report.hullId !== hullId ||
    (known && (report.revision < current.revision || report.pricePerPointMinor === current.pricePerPointMinor))
  )
    return current;
  return report;
}

export function afterAction(before: number | undefined, remaining: number) {
  if (before === undefined) return;
  return { before, after: Math.max(remaining, rules.rescueHull), patched: remaining < rules.rescueHull };
}

export function repairLimit(ship: HullCondition, purse: number) {
  return Math.min(maxHull - ship.hull, Math.floor(purse / ship.pricePerPointMinor));
}

export type RepairOrder = ReturnType<typeof repairOrder>;
export function repairOrder(commandId: string, epoch: number, ship: HullCondition, units: number) {
  if (!Number.isInteger(units) || units < 1 || units > maxHull - ship.hull) throw Error('Check the repair amount.');
  return {
    commandId,
    epoch,
    side: 'repair',
    commodity: ship.hullId,
    units,
    hullBefore: ship.hull,
    conditionRevision: ship.revision,
    total: ship.pricePerPointMinor * units,
  } as const;
}

/** On replay the receipt is the original one, but the ship may have fought or been repaired again. */
export function verifyRepair(port: string, order: RepairOrder, value: unknown, ship?: HullCondition) {
  if (typeof value === 'object' && value !== null && ship && ship.hullId === order.commodity) {
    const r: Record<string, unknown> = { ...value };
    const revision = order.conditionRevision + 1;
    const after = order.hullBefore + order.units;
    if (
      r.kind === 'repair' &&
      r.commandId === order.commandId &&
      r.settlementId === port &&
      r.hullId === order.commodity &&
      r.hullBefore === order.hullBefore &&
      r.hullAfter === after &&
      r.units === order.units &&
      r.total === order.total &&
      r.pricePerPointMinor === order.total / order.units &&
      r.conditionRevision === revision &&
      (ship.revision > revision || (ship.revision === revision && ship.hull === after))
    )
      return;
  }
  throw Error('Repair not confirmed.');
}
