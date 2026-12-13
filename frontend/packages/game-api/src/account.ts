export type JsonObject = Record<string, unknown>;

export const isRecord = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The signed-in captain as `/api/v1/me` and `/api/v1/auth/login` describe them (docs/api.md). */
export interface Account {
  readonly id: number;
  readonly email: string;
  readonly displayName: string;
  readonly emailVerified: boolean;
  readonly admin: boolean;
  /** ISO 8601 with offset, as the server wrote it. */
  readonly createdAt: string;
}

/** Reads `{"user": {...}}`; null when any field is missing or of the wrong type. */
export function parseAccountEnvelope(body: unknown): Account | null {
  return isRecord(body) ? parseAccount(body.user) : null;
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
  return { id, email, displayName, emailVerified, admin, createdAt };
}
