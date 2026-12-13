import { describe, expect, it } from 'vitest';
import shipyardParity from '@shared/data/economy/shipyard-parity.json';
import tradeParity from '@shared/data/economy/trade-parity.json';
import transferParity from '@shared/data/economy/transfer-parity.json';
import { transferCargo, type TransferRequest } from './inventory';
import { executeTrade, freshSave, holdMassKg, type Refusal, type TradeLabSave, type TradeRequest } from './rules';
import { fleet, newCaptain, yardOrder, type HullId, type YardItem } from './shipyard';
import { data, moored } from './testSupport';

/** The captain state the PHP rules work on (backend/src/Economy/Rules/RuleState.php). */
interface RuleState {
  readonly purseMinor: number;
  readonly hold: Readonly<Record<string, number>>;
  readonly entrepot: Readonly<Record<string, number>>;
  readonly activeHull: string;
  readonly ownedItems: readonly string[];
  readonly guide: { readonly oilUnits: number; readonly profitMinor: number; readonly storedOilUnits: number };
  readonly berth: string | null;
}

interface Vector<C> {
  readonly name: string;
  readonly state: RuleState;
  readonly command: C;
  readonly expect:
    | { readonly ok: true; readonly state: RuleState; readonly receipt?: Readonly<Record<string, unknown>> }
    | { readonly ok: false; readonly code: string; readonly message: string };
}

/** The imported JSON is typed per literal; the vectors are read through this shape instead. */
const vectorsOf = <C>(file: { readonly vectors: unknown }) => file.vectors as readonly Vector<C>[];

type Result = Refusal | { readonly ok: true; readonly save: TradeLabSave; readonly receipt?: object };

const toSave = (s: RuleState): TradeLabSave => ({
  ...freshSave(data),
  purseMinor: s.purseMinor,
  hold: s.hold,
  entrepot: s.entrepot,
  storedOilUnits: s.guide.storedOilUnits,
  dockedAt: s.berth,
  captain: {
    ...newCaptain(),
    hull: s.activeHull as HullId,
    owned: s.ownedItems as readonly YardItem[],
    oilUnits: s.guide.oilUnits,
    profitMinor: s.guide.profitMinor,
  },
});

const toState = (save: TradeLabSave): RuleState => ({
  purseMinor: save.purseMinor,
  hold: save.hold,
  entrepot: save.entrepot,
  activeHull: save.captain.hull,
  ownedItems: save.captain.owned,
  guide: {
    oilUnits: save.captain.oilUnits,
    profitMinor: save.captain.profitMinor,
    storedOilUnits: save.storedOilUnits,
  },
  berth: save.dockedAt,
});

/** Moored at the berth's anchorage, with the hold of the active hull. */
const berthed = (s: RuleState) => ({
  ship: moored(data.settlement(s.berth ?? 'velastra')!.harbour),
  capacityKg: fleet[s.activeHull as HullId].cargoCapacityKg,
});

function replay<C>(vectors: readonly Vector<C>[], run: (save: TradeLabSave, state: RuleState, command: C) => Result) {
  it.each(vectors)('$name', (v) => {
    const before = toSave(v.state);
    const result = run(before, v.state, v.command);
    if (!v.expect.ok) {
      expect(result).toEqual({ ok: false, reason: v.expect.message });
      return;
    }
    if (!result.ok) throw new Error(result.reason);
    expect(toState(result.save)).toEqual(v.expect.state);
    if (v.expect.receipt) expect(result.receipt).toMatchObject(v.expect.receipt);
    expect(toState(before)).toEqual(v.state);
  });
}

describe('PHP economy rule parity (shared/data/economy/*-parity.json)', () => {
  it('covers every refusal the server can answer', () => {
    const codes = [tradeParity, transferParity, shipyardParity].flatMap((file) =>
      vectorsOf<unknown>(file).flatMap((v) => (v.expect.ok ? [] : [v.expect.code])),
    );
    expect([...new Set(codes)].sort()).toEqual([
      'already_equipped',
      'cargo_too_heavy',
      'entrepot_full',
      'hold_full',
      'insufficient_funds',
      'invalid_quantity',
      'not_docked',
      'not_enough_cargo',
      'purse_full',
      'unknown_commodity',
      'unknown_item',
    ]);
  });

  describe('trade', () => {
    replay(vectorsOf<TradeRequest>(tradeParity), (save, state, command) => {
      const { ship, capacityKg } = berthed(state);
      return executeTrade(data, save, command, ship, capacityKg);
    });
  });

  describe('transfer', () => {
    replay(vectorsOf<TransferRequest>(transferParity), (save, state, command) => {
      const { ship, capacityKg } = berthed(state);
      return transferCargo(data, save, command, ship, capacityKg);
    });
  });

  describe('shipyard', () => {
    replay(vectorsOf<{ itemId: string }>(shipyardParity), (save, _state, command) =>
      yardOrder(save, command.itemId as YardItem, holdMassKg(data, save.hold)),
    );
  });
});
