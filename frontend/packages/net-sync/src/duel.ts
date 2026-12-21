import rules from '@shared/data/pve/duel.json';
import guns from '@shared/data/ships/guns.json';
import repairs from '@shared/data/ships/repairs.json';
import type { MovementPlan, SailSetting, parsePlan } from './protocol';

/** A private engagement. The command carries no pose, outcome or damage. */
type Side = 'port' | 'starboard';
export type DuelOrder = { epoch: number; commandId: string } & (
  | { order: 'invite'; targetId: number }
  | ({ id: number; revision: number } & ({ order: 'accept' | 'decline' | 'cancel' } | { order: 'fire'; side: Side }))
);

interface FiringPose {
  x: number;
  z: number;
  h: number;
  v: number;
}

export interface Volley {
  seq: number;
  actorId: number;
  side: Side;
  atMs: number;
  from: FiringPose;
  target: FiringPose;
  /** World point for splashes. A hit also has a contact in the ship's
   * coordinate system at dueMs, even when it arrives with a later poll. */
  rounds: { station: number; dueMs: number; x: number; z: number; damage: number; hitX?: number; hitZ?: number }[];
}

interface ArmedShip {
  hullId: string;
  gunPairs: number;
  plan: MovementPlan;
}

export interface NpcCombat extends ArmedShip {
  /** Omitted on fights that began before lasting hull damage. */
  startHull?: number;
  role: 'pirate' | 'escort';
  tactic: 'pursue' | 'broadside' | 'reload' | 'retreat';
  origin: { x: number; z: number };
  escapeRangeM: number;
  leashM: number;
  reloadMs: number;
  warningMs: number;
  escort?: ArmedShip & { id: number; name: string; sails: SailSetting; rowing: boolean; withdrawn?: boolean };
}

const results = [
  '',
  'victory',
  'defeat',
  'draw',
  'escaped',
  'withdrew',
  'sheltered',
  'disconnected',
  'expired',
  'declined',
  'cancelled',
  'interrupted',
] as const;

export interface Duel {
  id: number;
  /** Shared history position. Only the ordering captain's revision is a command precondition. */
  cursor: number;
  revision: number;
  phase: 'invited' | 'countdown' | 'fighting' | 'finished';
  outgoing: boolean;
  opponentId: number;
  npc?: NpcCombat;
  opponentName: string;
  opponentSails: 'full' | 'reefed' | 'furled';
  opponentRowing: boolean;
  invitedMs: number;
  expiresMs: number;
  startMs: number;
  endMs: number;
  resolvedMs: number;
  result: (typeof results)[number];
  hull: number;
  opponentHull: number;
  fired: number;
  hits: number;
  reserve: number;
  pairs: number;
  side: Side;
  rangeM: number;
  /** Signed degrees to bring the broadside around. Positive turns starboard. */
  errorDeg: number;
  bears: boolean;
  ready: number;
  /** Relative to serverTimeMs, -1 if out of range. */
  reloadMs: number;
  canFire: boolean;
  maxRangeM: number;
  volleys: Volley[];
}

export interface DuelReceipt {
  serverTimeMs: number;
  commandId: string;
  opened: number;
  duel: Duel;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function natural(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}
function side(value: unknown): value is Side {
  return value === 'port' || value === 'starboard';
}
function pose(p: unknown): p is FiringPose {
  return record(p) && [p.x, p.z, p.h, p.v].every(Number.isFinite);
}
function volley(v: unknown, enemy: number, ally?: number): v is Volley {
  return (
    record(v) &&
    natural(v.seq) &&
    ((natural(v.actorId) && v.actorId > 0) || v.actorId === enemy || (ally !== undefined && v.actorId === ally)) &&
    side(v.side) &&
    natural(v.atMs) &&
    pose(v.from) &&
    pose(v.target) &&
    Array.isArray(v.rounds) &&
    v.rounds.length >= 1 &&
    v.rounds.length <= 4 &&
    v.rounds.every(
      (r: unknown) =>
        record(r) &&
        natural(r.station) &&
        r.station >= 1 &&
        r.station <= 4 &&
        natural(r.dueMs) &&
        r.dueMs >= Number(v.atMs) &&
        Number.isFinite(r.x) &&
        Number.isFinite(r.z) &&
        ((r.hitX === undefined && r.hitZ === undefined) ||
          (Number.isFinite(r.hitX) && Number.isFinite(r.hitZ) && Number(r.damage) > 0)) &&
        natural(r.damage),
    )
  );
}

const hulls: Readonly<Record<string, { slotsPerSide: number }>> = guns.hulls;
function armedShip(ship: Record<string, unknown>, id: unknown, readPlan: typeof parsePlan): boolean {
  if (
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id >= 0 ||
    id < -2_000_000_000 ||
    typeof ship.hullId !== 'string' ||
    !Object.hasOwn(guns.hulls, ship.hullId) ||
    !natural(ship.gunPairs) ||
    ship.gunPairs < 1 ||
    ship.gunPairs > hulls[ship.hullId]!.slotsPerSide
  )
    return false;
  try {
    const plan = readPlan(ship.plan);
    return plan.actorId === id && plan.sceneId === 'sea:mediterranean' && !plan.intent;
  } catch {
    // Drop the optional combat report, never the owner's navigation plan.
    return false;
  }
}

function encounter(n: unknown, id: number, readPlan: typeof parsePlan): n is NpcCombat {
  if (!record(n) || !armedShip(n, id, readPlan)) return false;
  const ally = n.escort;
  return (
    (n.role === 'pirate' || n.role === 'escort') &&
    (n.startHull === undefined ||
      (natural(n.startHull) && n.startHull >= repairs.rescueHull && n.startHull <= repairs.maxHull)) &&
    (n.tactic === 'pursue' || n.tactic === 'broadside' || n.tactic === 'reload' || n.tactic === 'retreat') &&
    (n.reloadMs === -1 || natural(n.reloadMs)) &&
    (n.warningMs === -1 || natural(n.warningMs)) &&
    record(n.origin) &&
    Number.isFinite(n.origin.x) &&
    Number.isFinite(n.origin.z) &&
    natural(n.escapeRangeM) &&
    n.escapeRangeM > 0 &&
    natural(n.leashM) &&
    n.leashM > 0 &&
    (ally === undefined ||
      (n.role === 'pirate' &&
        record(ally) &&
        ally.id !== id &&
        armedShip(ally, ally.id, readPlan) &&
        typeof ally.name === 'string' &&
        ally.name.length > 0 &&
        ally.name.length <= 64 &&
        (ally.sails === 'full' || ally.sails === 'reefed' || ally.sails === 'furled') &&
        typeof ally.rowing === 'boolean' &&
        (ally.withdrawn === undefined || typeof ally.withdrawn === 'boolean')))
  );
}

export function validDuel(d: unknown, readPlan: typeof parsePlan): d is Duel {
  if (!record(d) || typeof d.opponentId !== 'number' || !Number.isSafeInteger(d.opponentId)) return false;
  const enemy = d.opponentId;
  const npc = d.npc;
  if (npc !== undefined && !encounter(npc, enemy, readPlan)) return false;
  if (npc === undefined ? enemy <= 0 : d.phase === 'invited') return false;
  return (
    natural(d.id) &&
    d.id > 0 &&
    (d.phase === 'invited' || d.phase === 'countdown' || d.phase === 'fighting' || d.phase === 'finished') &&
    results.some((r) => r === d.result) &&
    (d.phase === 'finished') === (d.result !== '') &&
    typeof d.opponentName === 'string' &&
    (d.opponentSails === 'full' || d.opponentSails === 'reefed' || d.opponentSails === 'furled') &&
    typeof d.opponentRowing === 'boolean' &&
    d.opponentName.length <= 64 &&
    [d.outgoing, d.bears, d.canFire].every((v) => typeof v === 'boolean') &&
    side(d.side) &&
    [
      d.cursor,
      d.revision,
      d.invitedMs,
      d.expiresMs,
      d.startMs,
      d.endMs,
      d.resolvedMs,
      d.fired,
      d.hits,
      d.reserve,
      d.pairs,
    ].every(natural) &&
    natural(d.hull) &&
    d.hull <= (npc?.startHull ?? rules.hull) &&
    natural(d.opponentHull) &&
    d.opponentHull <= rules.hull &&
    natural(d.ready) &&
    d.ready <= 4 &&
    (d.reloadMs === -1 || natural(d.reloadMs)) &&
    [d.rangeM, d.errorDeg, d.maxRangeM].every(Number.isFinite) &&
    Array.isArray(d.volleys) &&
    d.volleys.length <= 4 &&
    d.volleys.every((v: unknown) => volley(v, enemy, npc?.escort?.id))
  );
}

export function validReceipt(v: unknown, readPlan: typeof parsePlan): v is DuelReceipt {
  return (
    record(v) &&
    natural(v.serverTimeMs) &&
    typeof v.commandId === 'string' &&
    natural(v.opened) &&
    validDuel(v.duel, readPlan)
  );
}
