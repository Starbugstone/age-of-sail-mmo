import labControl from '@shared/data/economy/lab-settlement-control.json';
import type { TradeLabData } from './data';

const factions = [
  { id: 'merchants', name: 'Merchants' },
  { id: 'pirates', name: 'Pirates' },
] as const;
export type FactionName = (typeof factions)[number]['name'];

export interface SettlementControl {
  readonly regionId: string;
  readonly revision: number;
  owner(settlementId: string): FactionName | undefined;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Accept a complete regional snapshot. Late replies cannot roll back a newer assignment. */
export function readSettlementControl(
  data: TradeLabData,
  input: unknown,
  current?: SettlementControl,
): SettlementControl {
  if (!isRecord(input) || input.version !== 1 || input.regionId !== data.regionId)
    throw new RangeError('Invalid settlement control version or region');
  const { regionId, revision, owners } = input;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1)
    throw new RangeError('Invalid settlement control revision');
  if (current?.regionId === regionId && revision <= current.revision) return current;
  if (!Array.isArray(owners) || owners.length !== data.settlements.length)
    throw new RangeError('Expected one owner per settlement');

  const byId = new Map<string, FactionName>();
  for (const row of owners) {
    if (!isRecord(row)) throw new RangeError('Invalid settlement control entry');
    const { settlementId, factionId } = row;
    if (typeof settlementId !== 'string' || !data.settlement(settlementId) || byId.has(settlementId))
      throw new RangeError('Unknown or duplicate settlement');
    const faction = factions.find((f) => f.id === factionId);
    if (!faction) throw new RangeError('Unknown controlling faction');
    byId.set(settlementId, faction.name);
  }
  return Object.freeze({ regionId, revision, owner: (id: string) => byId.get(id) });
}

/** Illustrative owners for the offline lab. A live client uses the server's snapshot. */
export function loadLabSettlementControl(data: TradeLabData): SettlementControl {
  return readSettlementControl(data, labControl);
}
