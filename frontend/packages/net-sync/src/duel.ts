import rules from '@shared/data/pve/duel.json';

/** Private, signed-in, two-captain practice. The command carries no pose, outcome or damage. */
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
function volley(v: unknown): v is Volley {
  return (
    record(v) &&
    natural(v.seq) &&
    natural(v.actorId) &&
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

/** Isolate a malformed optional combat report from navigation. */
export function isDuel(d: unknown): d is Duel {
  return (
    record(d) &&
    natural(d.id) &&
    d.id > 0 &&
    (d.phase === 'invited' || d.phase === 'countdown' || d.phase === 'fighting' || d.phase === 'finished') &&
    results.some((r) => r === d.result) &&
    (d.phase === 'finished') === (d.result !== '') &&
    typeof d.opponentName === 'string' &&
    (d.opponentSails === 'full' || d.opponentSails === 'reefed' || d.opponentSails === 'furled') &&
    typeof d.opponentRowing === 'boolean' &&
    d.opponentName.length <= 64 &&
    natural(d.opponentId) &&
    d.opponentId > 0 &&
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
    d.hull <= rules.hull &&
    natural(d.opponentHull) &&
    d.opponentHull <= rules.hull &&
    natural(d.ready) &&
    d.ready <= 4 &&
    (d.reloadMs === -1 || natural(d.reloadMs)) &&
    [d.rangeM, d.errorDeg, d.maxRangeM].every(Number.isFinite) &&
    Array.isArray(d.volleys) &&
    d.volleys.length <= 4 &&
    d.volleys.every(volley)
  );
}

export function isDuelReceipt(v: unknown): v is DuelReceipt {
  return record(v) && natural(v.serverTimeMs) && typeof v.commandId === 'string' && natural(v.opened) && isDuel(v.duel);
}
