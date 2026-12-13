/**
 * Guest networking seam of the online build (docs/movement-sync.md#guests). The guest front door,
 * the demo-rules economy with nothing stored and the guest banner live in the account layer; this
 * module only starts the server's guest identity.
 * Identity always comes from the session cookie: the client never sends a key or a label.
 */
import { isRecord } from '@aos/game-api';

export interface GuestIdentity {
  /** What other players see, e.g. "Guest 4821". */
  readonly label: string;
}

const LABEL = /^Guest \d{4}$/;

function parseGuest(value: unknown): GuestIdentity | null {
  if (!isRecord(value) || typeof value.label !== 'string' || !LABEL.test(value.label)) return null;
  return { label: value.label };
}

export type GuestStart =
  | { readonly ok: true; readonly guest: GuestIdentity }
  | { readonly ok: false; readonly status: number; readonly code: string; readonly message: string };

/** Reads `POST /api/v1/auth/guest` (201 new, 200 the same guest again). */
export function parseGuestStart(status: number, body: unknown): GuestStart {
  const guest = status === 200 || status === 201 ? parseGuest(isRecord(body) ? body.guest : null) : null;
  if (guest) return { ok: true, guest };
  const error = isRecord(body) && isRecord(body.error) ? body.error : {};
  return {
    ok: false,
    status,
    code: typeof error.code === 'string' ? error.code : `http_${status}`,
    message: typeof error.message === 'string' ? error.message : 'The harbour could not start a guest voyage.',
  };
}

const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

async function bodyOf(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

/** Starts (or resumes) this browser's guest voyage: the online boot calls it on "Sail as a guest". */
export async function startGuestVoyage(fetchImpl: typeof fetch = fetch): Promise<GuestStart> {
  try {
    const response = await fetchImpl('/api/v1/auth/guest', {
      method: 'POST',
      credentials: 'same-origin',
      headers: JSON_HEADERS,
      body: '{}',
    });
    return parseGuestStart(response.status, await bodyOf(response));
  } catch {
    return { ok: false, status: 0, code: 'network', message: 'No answer from the harbour.' };
  }
}
