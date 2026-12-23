/** Announced open-water event. Coordinates in chart metres, times in UTC milliseconds. */
export interface KrakenWindow {
  name: string;
  x: number;
  z: number;
  startsMs: number;
  endsMs: number;
  radiusM: number;
  maxParticipants: number;
  rewardSilver: number;
  rewardPerExtraSilver: number;
}

export type KrakenAction = 'fire' | 'brace' | 'repair';
export interface KrakenOrder {
  epoch: number;
  id: number;
  revision: number;
  commandId: string;
  order: KrakenAction;
}

export interface KrakenPass {
  kind: 'slam' | 'grab' | 'dive';
  x: number;
  z: number;
  bearing: number;
  targetX: number;
  targetZ: number;
  radiusM: number;
  damage: number;
  startsMs: number;
  warnMs: number;
  impactMs: number;
  exposedMs: number;
  diveMs: number;
  nextMs: number;
  pace: number;
  furious: boolean;
  resolved: boolean;
  brokenMs: number;
}

export interface KrakenShip {
  actorId: number;
  status: 'sunk' | 'fighting';
  hull: number;
  hits: number;
}

export interface KrakenBattle {
  id: number;
  /** Shared log cursor. Commands check the ordering captain's revision, independent of other captains. */
  cursor: number;
  revision: number;
  startMs: number;
  endMs: number;
  resolvedMs: number;
  wave: number;
  pass: KrakenPass;
  strength: number;
  lastHitMs: number;
  ships: KrakenShip[];
  result: '' | 'victory' | 'defeat' | 'abandoned' | 'expired';
  shareMinor: number;
  status: KrakenShip['status'] | 'withdrawn';
  hull: number;
  kits: number;
  braceUntilMs: number;
  repairMs: number;
  gripMs: number;
  lastBlowMs: number;
  lastLoss: number;
  hits: number;
  fired: number;
  reserve: number;
  pairs: number;
  roundsPerPair: number;
  protected: boolean;
  side: 'port' | 'starboard';
  reloadMs: number;
  ready: number;
  canFire: boolean;
  canBrace: boolean;
  canRepair: boolean;
}

export interface KrakenReport {
  /** The hunt this ship is in, or else the nearest Kraken still open to this captain. */
  window: KrakenWindow;
  /** Further Kraken this captain can still hunt, for the chart. */
  others?: KrakenWindow[];
  battle?: KrakenBattle;
  waiting?: boolean;
  pollMs?: number;
}

export interface KrakenReceipt {
  serverTimeMs: number;
  commandId: string;
  opened: number;
  battle: KrakenBattle;
  salvo: { station: number; dueMs: number; damage: number }[];
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function natural(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
function integers(row: Record<string, unknown>, keys: readonly string[]) {
  return keys.every((key) => natural(row[key]));
}
function pass(p: unknown): p is KrakenPass {
  return (
    record(p) &&
    (p.kind === 'slam' || p.kind === 'grab' || p.kind === 'dive') &&
    [p.x, p.z, p.bearing, p.targetX, p.targetZ, p.pace].every(Number.isFinite) &&
    typeof p.pace === 'number' &&
    p.pace > 0 &&
    p.pace < 2 &&
    integers(p, ['radiusM', 'damage', 'exposedMs', 'diveMs', 'brokenMs']) &&
    natural(p.startsMs) &&
    natural(p.warnMs) &&
    natural(p.impactMs) &&
    natural(p.nextMs) &&
    p.startsMs < p.warnMs &&
    p.warnMs < p.impactMs &&
    p.impactMs < p.nextMs &&
    typeof p.furious === 'boolean' &&
    typeof p.resolved === 'boolean'
  );
}
function ship(s: unknown): s is KrakenShip {
  return record(s) && (s.status === 'fighting' || s.status === 'sunk') && integers(s, ['actorId', 'hull', 'hits']);
}
function battle(b: unknown): b is KrakenBattle {
  return (
    record(b) &&
    pass(b.pass) &&
    Array.isArray(b.ships) &&
    b.ships.length <= 12 &&
    b.ships.every(ship) &&
    (b.side === 'port' || b.side === 'starboard') &&
    (b.status === 'withdrawn' || b.status === 'fighting' || b.status === 'sunk') &&
    (b.result === '' ||
      b.result === 'victory' ||
      b.result === 'defeat' ||
      b.result === 'expired' ||
      b.result === 'abandoned') &&
    [b.protected, b.canFire, b.canBrace, b.canRepair].every((v) => typeof v === 'boolean') &&
    Number.isSafeInteger(b.reloadMs) &&
    integers(b, [
      'id',
      'cursor',
      'revision',
      'startMs',
      'endMs',
      'resolvedMs',
      'wave',
      'strength',
      'lastHitMs',
      'shareMinor',
      'hull',
      'kits',
      'braceUntilMs',
      'repairMs',
      'gripMs',
      'lastBlowMs',
      'lastLoss',
      'hits',
      'fired',
      'reserve',
      'pairs',
      'roundsPerPair',
      'ready',
    ])
  );
}

function huntWindow(w: unknown): w is KrakenWindow {
  return (
    record(w) &&
    typeof w.name === 'string' &&
    w.name.length <= 64 &&
    Number.isFinite(w.x) &&
    Number.isFinite(w.z) &&
    natural(w.maxParticipants) &&
    w.maxParticipants > 0 &&
    w.maxParticipants <= 12 &&
    natural(w.startsMs) &&
    natural(w.endsMs) &&
    w.startsMs < w.endsMs &&
    integers(w, ['radiusM', 'rewardSilver', 'rewardPerExtraSilver'])
  );
}

/** A malformed event should never prevent the ship from receiving its plan. */
export function krakenReport(value: unknown): KrakenReport | undefined {
  if (!record(value) || !huntWindow(value.window)) return;
  const { window: w, others } = value;
  if (
    (others !== undefined && (!Array.isArray(others) || others.length > 4 || !others.every(huntWindow))) ||
    (value.pollMs !== undefined && !natural(value.pollMs)) ||
    (value.waiting !== undefined && typeof value.waiting !== 'boolean') ||
    (value.battle !== undefined &&
      (!battle(value.battle) || value.battle.id !== w.startsMs || value.battle.ships.length > w.maxParticipants))
  )
    return;
  return { window: w, others, battle: value.battle, waiting: value.waiting, pollMs: value.pollMs };
}

export function isKrakenReceipt(value: unknown): value is KrakenReceipt {
  return (
    record(value) &&
    natural(value.serverTimeMs) &&
    typeof value.commandId === 'string' &&
    natural(value.opened) &&
    battle(value.battle) &&
    Array.isArray(value.salvo) &&
    value.salvo.length <= 4 &&
    value.salvo.every(
      (s) =>
        record(s) && natural(s.station) && s.station >= 1 && s.station <= 4 && natural(s.dueMs) && natural(s.damage),
    )
  );
}
