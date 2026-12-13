/**
 * The read model the HUD and dialogs render, built from a save and the ship probe. Pure, so the lab
 * authority and a server-backed authority (which mirrors the server's state into a save) share it.
 */
import type { LabShipProbe } from './authority';
import { contractSnapshot } from './contracts';
import type { TradeLabData } from './data';
import { battleSnapshot, parleyOptions } from './encounter';
import { patrol } from './patrol';
import { piracySnapshot } from './piracy';
import type { RegionalDay, RegionalEvents } from './regionalDay';
import {
  castProgress,
  cargoLoadFraction,
  checkDock,
  formatMoney,
  groundAt,
  holdMassKg,
  holdSpaceUnits,
  runningCatch,
  type FishingCast,
  type TradeLabSave,
} from './rules';
import { SAVE_KEY } from './save';
import type { FactionName, SettlementControl } from './settlementControl';
import { condition, type Captain } from './shipyard';

interface DockSnapshot {
  readonly settlementId: string;
  readonly name: string;
  readonly owner: FactionName;
}

/** Which parts of the game this authority can run. Features off show "offline demo only" in the UI. */
export interface TradeFeatures {
  readonly trade: boolean;
  readonly entrepot: boolean;
  readonly shipyard: boolean;
  readonly fishing: boolean;
  readonly contracts: boolean;
  readonly patrol: boolean;
  readonly piracy: boolean;
  readonly repair: boolean;
}

export const ALL_FEATURES: TradeFeatures = Object.freeze({
  trade: true,
  entrepot: true,
  shipyard: true,
  fishing: true,
  contracts: true,
  patrol: true,
  piracy: true,
  repair: true,
});

export interface TradeLabSnapshot {
  /** 'lab': held by this browser and trusted by nothing. 'server': a mirror of the server's state. */
  readonly authority: 'lab' | 'server';
  readonly features: TradeFeatures;
  /** A command is waiting for the server. Always false in the lab. */
  readonly pending: boolean;
  readonly regionalDay: RegionalDay | null;
  readonly captain: Captain;
  readonly contracts: ReturnType<typeof contractSnapshot>;
  readonly piracy: ReturnType<typeof piracySnapshot>;
  readonly patrol: ReturnType<typeof battleSnapshot> & {
    readonly parley: ReturnType<typeof parleyOptions>;
    readonly lastDefeat: TradeLabSave['encounter'];
    readonly bounty: string;
    readonly capturePay: string;
    readonly repairs: string;
  };
  readonly saveKey: string;
  readonly clockSec: number;
  readonly persisted: boolean;
  readonly loadProblem: string | null;
  readonly wallet: { readonly minor: number; readonly text: string; readonly currency: string };
  readonly hold: {
    readonly capacityKg: number;
    readonly usedKg: number;
    readonly loadFraction: number;
    readonly items: readonly { commodityId: string; name: string; units: number; unitLabel: string; massKg: number }[];
  };
  readonly entrepot: TradeLabSave['entrepot'];
  readonly storedOilUnits: number;
  readonly docked: DockSnapshot | null;
  /** Where the ship could dock now, or why not (null when nothing is in reach). */
  readonly dock: DockSnapshot | null;
  readonly dockRefusal: string | null;
  readonly market: readonly {
    commodityId: string;
    name: string;
    unit: string;
    unitPlural: string;
    unitMassKg: number;
    buyMinor: number;
    sellMinor: number;
    held: number;
    room: number;
  }[];
  readonly fishing: {
    readonly openGrounds: readonly string[];
    readonly ground: { readonly id: string; readonly name: string; readonly kind: string } | null;
    readonly bout: boolean;
    readonly cooldownSec: number;
    readonly cast:
      (FishingCast & { readonly groundName: string; elapsedSec: number; readyInSec: number; fullInSec: number }) | null;
  };
  readonly lastMessage: string;
}

export type SnapshotProbe = Pick<LabShipProbe, 'reading' | 'capacityKg' | 'calendar' | 'feedingBout' | 'merchants'>;

/** State an authority holds outside the save. */
export interface SnapshotContext {
  readonly control: SettlementControl;
  readonly events: RegionalEvents | undefined;
  readonly lastDefeat: TradeLabSave['encounter'];
  readonly persisted: boolean;
  readonly loadProblem: string | null;
  readonly lastMessage: string;
  readonly authority?: TradeLabSnapshot['authority'];
  readonly features?: TradeFeatures;
  readonly pending?: boolean;
}

export function buildSnapshot(
  data: TradeLabData,
  save: TradeLabSave,
  probe: SnapshotProbe,
  now: number,
  context: SnapshotContext,
): TradeLabSnapshot {
  const { control, events } = context;
  const dockSnapshot = (settlementId: string): DockSnapshot => ({
    settlementId,
    name: data.settlement(settlementId)!.name,
    owner: control.owner(settlementId)!,
  });
  const ship = probe.reading();
  const capacityKg = probe.capacityKg();
  const check = checkDock(data, ship);
  const nearest = check.ok
    ? data.settlement(check.settlementId)
    : data.settlements.find((s) => Math.hypot(ship.pos.x - s.harbour.x, ship.pos.z - s.harbour.z) <= s.dockRadiusM);
  const ground = groundAt(data, ship.pos);
  const cast = save.cast;
  const castGround = cast ? data.ground(cast.groundId) : undefined;
  const calendar = probe.calendar();
  return {
    authority: context.authority ?? 'lab',
    features: context.features ?? ALL_FEATURES,
    pending: context.pending ?? false,
    regionalDay: events ? { utcDay: events.utcDay, seed: events.seed } : null,
    captain: save.captain,
    contracts: contractSnapshot(save, ship, now, events),
    piracy: piracySnapshot(save, ship, probe.merchants?.() ?? [], now, data, capacityKg),
    patrol: {
      ...battleSnapshot(
        save,
        ship,
        now,
        holdSpaceUnits(data, save.hold, capacityKg, patrol.prize.commodity) >= patrol.prize.units,
      ),
      parley: parleyOptions(save, data),
      lastDefeat: context.lastDefeat,
      bounty: formatMoney(patrol.bountyMinor, data.currency),
      capturePay: formatMoney(patrol.captureMinor, data.currency),
      repairs: formatMoney(condition(save.captain).costMinor, data.currency),
    },
    saveKey: SAVE_KEY,
    clockSec: now,
    persisted: context.persisted,
    loadProblem: context.loadProblem,
    wallet: { minor: save.purseMinor, text: formatMoney(save.purseMinor, data.currency), currency: data.currency.id },
    hold: {
      capacityKg,
      usedKg: holdMassKg(data, save.hold),
      loadFraction: cargoLoadFraction(data, save.hold, capacityKg),
      items: data.commodities
        .filter((c) => save.hold[c.id])
        .map((c) => {
          const units = save.hold[c.id]!;
          return {
            commodityId: c.id,
            name: c.name,
            units,
            unitLabel: units === 1 ? c.unit : c.unitPlural,
            massKg: units * c.unitMassKg,
          };
        }),
    },
    entrepot: save.entrepot,
    storedOilUnits: save.storedOilUnits,
    docked: save.dockedAt ? dockSnapshot(save.dockedAt) : null,
    dock: nearest ? dockSnapshot(nearest.id) : null,
    dockRefusal: check.ok ? null : nearest ? check.reason : null,
    market: save.dockedAt
      ? data.commodities.map((c) => {
          const p = data.price(save.dockedAt!, c.id)!;
          return {
            commodityId: c.id,
            name: c.name,
            unit: c.unit,
            unitPlural: c.unitPlural,
            unitMassKg: c.unitMassKg,
            buyMinor: p.buy,
            sellMinor: p.sell,
            held: save.hold[c.id] ?? 0,
            room: holdSpaceUnits(data, save.hold, capacityKg, c.id),
          };
        })
      : [],
    fishing: {
      openGrounds: data.grounds
        .filter((g) => runningCatch(g, calendar) && (save.cooldowns[g.id] ?? -Infinity) <= now)
        .map((g) => g.id),
      ground: ground ? { id: ground.id, name: ground.name, kind: ground.kind } : null,
      bout: !!ground && probe.feedingBout(ground),
      cooldownSec: ground ? Math.max(0, Math.ceil((save.cooldowns[ground.id] ?? -Infinity) - now)) : 0,
      cast: cast && castGround ? { ...cast, groundName: castGround.name, ...castProgress(data, cast, now) } : null,
    },
    lastMessage: context.lastMessage,
  };
}
