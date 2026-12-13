import { isRecord, type JsonObject } from './account';

/** Wardrobe keys and toggles as the server stores them (shared/data/captain/wardrobe.json). */
export type CaptainLookJson = Readonly<Record<string, string | boolean>>;

export interface CaptainBerth {
  readonly dockedAt: string | null;
  readonly originId: string;
  readonly departedAtMs: number;
}

/** The one captain JSON shape of the API (docs/api.md#captain). */
export interface ServerCaptain {
  readonly revision: number;
  readonly name: string;
  readonly createdAt: string;
  readonly look: CaptainLookJson;
  readonly guide: {
    readonly enabled: boolean;
    readonly oilUnits: number;
    readonly storedOilUnits: number;
    readonly profitMinor: number;
  };
  readonly purseMinor: number;
  readonly ship: {
    readonly activeHull: string;
    readonly owned: readonly string[];
    readonly capacityKg: number;
    readonly holdMassKg: number;
  };
  readonly hold: Readonly<Record<string, number>>;
  readonly entrepot: Readonly<Record<string, number>>;
  readonly berth: CaptainBerth | null;
}

/** Feature switches by name. A name the server leaves out is off. */
export type ServerFeatures = Readonly<Record<string, boolean>>;

export type Bootstrap =
  | {
      readonly unchanged: false;
      readonly serverTimeMs: number;
      readonly user: { readonly id: number; readonly displayName: string; readonly admin: boolean };
      readonly rulesVersion: string;
      readonly features: ServerFeatures;
      readonly captain: ServerCaptain | null;
    }
  | { readonly unchanged: true; readonly serverTimeMs: number; readonly revision: number };

/** A trade, transfer or yard order the server applied, or replayed for a repeated `commandId`. */
export interface CommandAnswer {
  readonly receipt: JsonObject;
  readonly replayed: boolean;
  readonly captain: ServerCaptain;
}

const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function counts(value: unknown): Record<string, number> | null {
  if (!isRecord(value) && !(Array.isArray(value) && value.length === 0)) return null;
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(value)) {
    if (!count(n)) return null;
    if (n > 0) out[id] = n;
  }
  return out;
}

function look(value: unknown): CaptainLookJson | null {
  if (!isRecord(value) && !(Array.isArray(value) && value.length === 0)) return null;
  const out: Record<string, string | boolean> = {};
  for (const [key, v] of Object.entries(value)) {
    if (typeof v !== 'string' && typeof v !== 'boolean') return null;
    out[key] = v;
  }
  return out;
}

function berth(value: unknown): CaptainBerth | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  const { dockedAt, originId, departedAtMs } = value;
  if ((dockedAt !== null && typeof dockedAt !== 'string') || typeof originId !== 'string' || !count(departedAtMs))
    return undefined;
  return { dockedAt, originId, departedAtMs };
}

/** Server JSON is untrusted input here too: null when any field is missing or of the wrong type. */
export function parseCaptain(value: unknown): ServerCaptain | null {
  if (!isRecord(value)) return null;
  const { revision, name, createdAt, guide, purseMinor, ship } = value;
  const parsedLook = look(value.look);
  const hold = counts(value.hold);
  const entrepot = counts(value.entrepot);
  const parsedBerth = berth(value.berth);
  if (
    !count(revision) ||
    typeof name !== 'string' ||
    typeof createdAt !== 'string' ||
    !count(purseMinor) ||
    !parsedLook ||
    !hold ||
    !entrepot ||
    parsedBerth === undefined ||
    !isRecord(guide) ||
    typeof guide.enabled !== 'boolean' ||
    !count(guide.oilUnits) ||
    !count(guide.storedOilUnits) ||
    !count(guide.profitMinor) ||
    !isRecord(ship) ||
    typeof ship.activeHull !== 'string' ||
    !Array.isArray(ship.owned) ||
    !ship.owned.every((id) => typeof id === 'string') ||
    !count(ship.capacityKg) ||
    !count(ship.holdMassKg)
  ) {
    return null;
  }
  return {
    revision,
    name,
    createdAt,
    look: parsedLook,
    guide: {
      enabled: guide.enabled,
      oilUnits: guide.oilUnits,
      storedOilUnits: guide.storedOilUnits,
      profitMinor: guide.profitMinor,
    },
    purseMinor,
    ship: {
      activeHull: ship.activeHull,
      owned: ship.owned,
      capacityKg: ship.capacityKg,
      holdMassKg: ship.holdMassKg,
    },
    hold,
    entrepot,
    berth: parsedBerth,
  };
}

function features(value: unknown): ServerFeatures | null {
  if (!isRecord(value)) return null;
  const out: Record<string, boolean> = {};
  for (const [name, on] of Object.entries(value)) out[name] = on === true;
  return out;
}

export function parseBootstrap(body: unknown): Bootstrap | undefined {
  if (!isRecord(body) || !count(body.serverTimeMs)) return undefined;
  if (body.unchanged === true) {
    return count(body.revision)
      ? { unchanged: true, serverTimeMs: body.serverTimeMs, revision: body.revision }
      : undefined;
  }
  const { user, rulesVersion } = body;
  const parsedFeatures = features(body.features);
  const captain = body.captain === null ? null : parseCaptain(body.captain);
  if (
    !isRecord(user) ||
    !count(user.id) ||
    typeof user.displayName !== 'string' ||
    typeof user.admin !== 'boolean' ||
    typeof rulesVersion !== 'string' ||
    !parsedFeatures ||
    (body.captain !== null && !captain)
  ) {
    return undefined;
  }
  return {
    unchanged: false,
    serverTimeMs: body.serverTimeMs,
    user: { id: user.id, displayName: user.displayName, admin: user.admin },
    rulesVersion,
    features: parsedFeatures,
    captain,
  };
}

/** `{"captain": {...}}` from the captain endpoints. */
export function parseCaptainEnvelope(body: unknown): ServerCaptain | undefined {
  return (isRecord(body) && parseCaptain(body.captain)) || undefined;
}

export function parseCommandAnswer(body: unknown): CommandAnswer | undefined {
  if (!isRecord(body) || !isRecord(body.receipt) || typeof body.replayed !== 'boolean') return undefined;
  const captain = parseCaptain(body.captain);
  return captain ? { receipt: body.receipt, replayed: body.replayed, captain } : undefined;
}
