export type JsonObject = Record<string, unknown>;

export const isRecord = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whole percentages. Muting preserves all three levels. */
export interface SoundSettings {
  readonly muted: boolean;
  readonly volume: number;
  readonly ambient: number;
  readonly effects: number;
}

export interface SavedSound extends SoundSettings {
  readonly revision: number;
}

const percentage = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 100;

function parseSound(value: unknown): SavedSound | undefined {
  if (!isRecord(value)) return undefined;
  const { muted, volume, ambient, effects, revision } = value;
  if (
    typeof muted !== 'boolean' ||
    !percentage(volume) ||
    !percentage(ambient) ||
    !percentage(effects) ||
    typeof revision !== 'number' ||
    !Number.isInteger(revision) ||
    revision < 0 ||
    revision > 0xffffffff
  )
    return undefined;
  return { muted, volume, ambient, effects, revision };
}

/** The signed-in captain as `/api/v1/me` and `/api/v1/auth/login` describe them (docs/api.md). */
export interface Account {
  readonly id: number;
  readonly email: string;
  readonly displayName: string;
  readonly emailVerified: boolean;
  readonly admin: boolean;
  /** ISO 8601 with offset, as the server wrote it. */
  readonly createdAt: string;
  /** Older servers can omit the mix. Never send a default in place of a missing revision. */
  readonly sound?: SavedSound;
}

/** Reads `{"user": {...}}`; null when any field is missing or of the wrong type. */
export function parseAccountEnvelope(body: unknown): Account | null {
  return isRecord(body) ? parseAccount(body.user) : null;
}

/** `GET /api/v1/auth/session`: the captain (null without a session) and the admin's guest-play switch. */
export interface SessionAnswer {
  readonly user: Account | null;
  /** Only an explicit `true` opens guest voyages; a missing or malformed field keeps them closed. */
  readonly guestPlay: boolean;
}

export function parseSession(body: unknown): SessionAnswer | undefined {
  const user = parseSessionBody(body);
  if (user === undefined || !isRecord(body)) return undefined;
  return { user, guestPlay: body.guestPlay === true };
}

/**
 * Reads `GET /api/v1/auth/session`: `{"authenticated": false}` is null (no session),
 * `{"authenticated": true, "user": {...}}` the captain, anything else undefined (malformed).
 */
export function parseSessionBody(body: unknown): Account | null | undefined {
  if (!isRecord(body)) return undefined;
  if (body.authenticated === false) return null;
  if (body.authenticated !== true) return undefined;
  return parseAccount(body.user) ?? undefined;
}

function parseAccount(user: unknown): Account | null {
  if (!isRecord(user)) return null;
  const { id, email, displayName, emailVerified, admin, createdAt } = user;
  if (
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    typeof email !== 'string' ||
    typeof displayName !== 'string' ||
    displayName === '' ||
    typeof emailVerified !== 'boolean' ||
    typeof admin !== 'boolean' ||
    typeof createdAt !== 'string'
  ) {
    return null;
  }
  const sound = parseSound(user.sound);
  return { id, email, displayName, emailVerified, admin, createdAt, ...(sound && { sound }) };
}
