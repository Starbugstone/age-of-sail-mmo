import { isRecord } from './account';

/** One of the account's captains as `GET /api/v1/captains` lists it (docs/api.md#captains). */
export interface CaptainSummary {
  readonly id: number;
  readonly name: string;
  readonly active: boolean;
}

/** The account's captains: which one it sails, its limit, and the page that manages them. */
export interface CaptainRoster {
  readonly activeCaptainId: number | null;
  readonly limit: number;
  readonly captains: readonly CaptainSummary[];
  /** Same-origin path of the captains page (choose, commission, see where each one is). */
  readonly captainsUrl: string;
}

const id = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

/** Server JSON is untrusted: null when any field is missing or of the wrong type. */
export function parseCaptainRoster(value: unknown): CaptainRoster | null {
  if (!isRecord(value) || !Array.isArray(value.captains) || !isRecord(value.links)) return null;
  const { activeCaptainId, limit } = value;
  const url = value.links.captains;
  if ((activeCaptainId !== null && !id(activeCaptainId)) || !id(limit)) return null;
  // Only a same-origin absolute path: the game links to it.
  if (typeof url !== 'string' || !/^\/[a-z0-9/_-]*$/i.test(url)) return null;
  const captains: CaptainSummary[] = [];
  for (const c of value.captains) {
    if (!isRecord(c) || !id(c.id) || typeof c.name !== 'string' || typeof c.active !== 'boolean') return null;
    captains.push({ id: c.id, name: c.name, active: c.active });
  }
  return { activeCaptainId, limit, captains, captainsUrl: url };
}

/** The captain the account sails now, or null when it has none. */
export function activeCaptain(roster: CaptainRoster): CaptainSummary | null {
  return roster.captains.find((c) => c.active) ?? null;
}
