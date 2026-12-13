import { isRecord, parseAccountEnvelope, parseSession, type Account, type SessionAnswer } from './account';
import {
  parseBootstrap,
  parseCaptain,
  parseCaptainEnvelope,
  parseCommandAnswer,
  type Bootstrap,
  type CaptainLookJson,
  type CommandAnswer,
  type ServerCaptain,
} from './captain';

/** Why a call did not succeed. `http` carries the backend's `{"error": {...}}` body. */
export type ApiFailure =
  | {
      readonly kind: 'http';
      readonly status: number;
      readonly code: string;
      readonly message: string;
      /** Input name to problem, on a 422 `invalid_input`. */
      readonly fields: Readonly<Record<string, string>>;
      /** Seconds from `Retry-After` on a 429 or 503, when the server sent one. */
      readonly retryAfterSec: number | null;
      /** `retryAfterMs` from the error body (e.g. `passage_too_short`). */
      readonly retryAfterMs: number | null;
      /** The current captain a captain or economy refusal carries (docs/api.md#captain). */
      readonly captain: ServerCaptain | null;
    }
  | { readonly kind: 'network' }
  | { readonly kind: 'timeout' }
  /** A success status whose body does not match the documented shape. */
  | { readonly kind: 'invalid-response'; readonly status: number };

export type ApiResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ApiFailure };

export interface Credentials {
  readonly email: string;
  readonly password: string;
}

export interface Registration extends Credentials {
  readonly displayName: string;
}

export type BerthRequest = { readonly action: 'dock'; readonly settlementId: string } | { readonly action: 'undock' };

export interface TradeCommand {
  readonly commandId: string;
  readonly settlementId: string;
  readonly side: 'buy' | 'sell';
  readonly commodityId: string;
  readonly quantity: number;
  readonly limitTotalMinor?: number;
}

export interface TransferCommand {
  readonly commandId: string;
  readonly direction: 'deposit' | 'withdraw';
  readonly commodityId: string;
  readonly quantity: number;
}

export interface YardOrderCommand {
  readonly commandId: string;
  readonly itemId: string;
  readonly limitPriceMinor?: number;
}

export interface GameApi {
  /** Public and always 200: the captain (null without a session) and `guestPlay`. Boot and session checks use it. */
  session(): Promise<ApiResult<SessionAnswer>>;
  me(): Promise<ApiResult<Account>>;
  login(credentials: Credentials): Promise<ApiResult<Account>>;
  logout(): Promise<ApiResult<null>>;
  /** 202 whether or not the address already has an account: the next step is the inbox. */
  register(registration: Registration): Promise<ApiResult<null>>;
  resendVerification(email: string): Promise<ApiResult<null>>;
  requestPasswordReset(email: string): Promise<ApiResult<null>>;
  /** `GET /api/v1/captain`; `unchanged` when `knownRevision` is still current. */
  captain(knownRevision?: number): Promise<ApiResult<Bootstrap>>;
  /** Commissions the account's captain; repeating it returns the same captain. */
  createCaptain(look: CaptainLookJson): Promise<ApiResult<ServerCaptain>>;
  setLook(look: CaptainLookJson): Promise<ApiResult<ServerCaptain>>;
  setGuide(enabled: boolean): Promise<ApiResult<ServerCaptain>>;
  /** INTERIM dock and undock claims (server movement replaces them). */
  berth(request: BerthRequest): Promise<ApiResult<ServerCaptain>>;
  trade(command: TradeCommand): Promise<ApiResult<CommandAnswer>>;
  transfer(command: TransferCommand): Promise<ApiResult<CommandAnswer>>;
  yardOrder(command: YardOrderCommand): Promise<ApiResult<CommandAnswer>>;
  /** Called when a request that needs a session gets 401. Returns the unsubscribe function. */
  onSessionExpired(listener: () => void): () => void;
}

export interface GameApiOptions {
  /** The page's URL. The API is same-origin at `/api/v1/` (the host serves the game at `/`). */
  readonly pageUrl: string | URL;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  /** For `Retry-After` given as an HTTP date. */
  readonly now?: () => number;
  /** Sent as `X-Rules-Version`; the server answers 409 `rules_changed` when its rules differ. */
  readonly rulesVersion?: string;
}

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

type Request = { readonly method: 'GET' } | { readonly method: 'POST' | 'PUT'; readonly body: object };

export function parseRetryAfter(header: string | null, nowMs: number): number | null {
  if (header === null) return null;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Number(value);
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - nowMs) / 1000));
}

function failureFrom(status: number, body: unknown, retryAfterSec: number | null): ApiFailure {
  const error = isRecord(body) && isRecord(body.error) ? body.error : {};
  const retryAfterMs = error.retryAfterMs;
  const fields: Record<string, string> = {};
  if (isRecord(error.fields)) {
    for (const [name, problem] of Object.entries(error.fields)) {
      if (typeof problem === 'string') fields[name] = problem;
    }
  }
  return {
    kind: 'http',
    status,
    code: typeof error.code === 'string' ? error.code : 'http_error',
    message: typeof error.message === 'string' ? error.message : '',
    fields,
    retryAfterSec,
    retryAfterMs:
      typeof retryAfterMs === 'number' && Number.isSafeInteger(retryAfterMs) && retryAfterMs >= 0 ? retryAfterMs : null,
    captain: isRecord(body) ? parseCaptain(body.captain) : null,
  };
}

const accepted = (answer: Answer): null | undefined => (answer.status >= 200 && answer.status < 300 ? null : undefined);
const account = (answer: Answer): Account | undefined =>
  answer.status === 200 ? (parseAccountEnvelope(answer.body) ?? undefined) : undefined;
const sessionAnswer = (answer: Answer): SessionAnswer | undefined =>
  answer.status === 200 ? parseSession(answer.body) : undefined;
const bootstrap = (answer: Answer): Bootstrap | undefined =>
  answer.status === 200 ? parseBootstrap(answer.body) : undefined;
const captainEnvelope = (answer: Answer): ServerCaptain | undefined => parseCaptainEnvelope(answer.body);
const commandAnswer = (answer: Answer): CommandAnswer | undefined =>
  answer.status === 200 ? parseCommandAnswer(answer.body) : undefined;

export function createGameApi({
  pageUrl,
  fetch: fetchImpl = globalThis.fetch,
  timeoutMs = 10_000,
  now = Date.now,
  rulesVersion,
}: GameApiOptions): GameApi {
  const base = new URL(pageUrl);
  const listeners = new Set<() => void>();

  async function call<T>(
    path: string,
    request: Request,
    read: (answer: Answer) => T | undefined,
    needsSession = true,
  ): Promise<ApiResult<T>> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    let answer: Answer;
    let retryAfter: string | null;
    try {
      const response = await fetchImpl(new URL(path, base), {
        method: request.method,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          ...(request.method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
          ...(rulesVersion ? { 'X-Rules-Version': rulesVersion } : {}),
        },
        body: request.method === 'GET' ? undefined : JSON.stringify(request.body),
        signal: abort.signal,
      });
      const text = await response.text();
      let body: unknown = null;
      if (text !== '') {
        try {
          body = JSON.parse(text);
        } catch {
          body = undefined;
        }
      }
      answer = { status: response.status, body };
      retryAfter = response.headers.get('Retry-After');
    } catch {
      return { ok: false, error: abort.signal.aborted ? { kind: 'timeout' } : { kind: 'network' } };
    } finally {
      clearTimeout(timer);
    }

    if (answer.status >= 200 && answer.status < 300) {
      const value = read(answer);
      return value === undefined
        ? { ok: false, error: { kind: 'invalid-response', status: answer.status } }
        : { ok: true, value };
    }
    if (answer.status === 401 && needsSession) {
      for (const listener of [...listeners]) listener();
    }
    const retryAfterSec = answer.status === 429 || answer.status === 503 ? parseRetryAfter(retryAfter, now()) : null;
    return { ok: false, error: failureFrom(answer.status, answer.body, retryAfterSec) };
  }

  return {
    session: () => call('/api/v1/auth/session', { method: 'GET' }, sessionAnswer, false),
    me: () => call('/api/v1/me', { method: 'GET' }, account),
    login: ({ email, password }) =>
      call('/api/v1/auth/login', { method: 'POST', body: { email, password } }, account, false),
    logout: () => call('/api/v1/auth/logout', { method: 'POST', body: {} }, accepted, false),
    register: ({ email, displayName, password }) =>
      call('/api/v1/auth/register', { method: 'POST', body: { email, displayName, password } }, accepted, false),
    resendVerification: (email) =>
      call('/api/v1/auth/verification/resend', { method: 'POST', body: { email } }, accepted, false),
    requestPasswordReset: (email) =>
      call('/api/v1/auth/password-reset', { method: 'POST', body: { email } }, accepted, false),
    captain: (knownRevision) =>
      call(
        knownRevision === undefined ? '/api/v1/captain' : `/api/v1/captain?knownRevision=${knownRevision}`,
        { method: 'GET' },
        bootstrap,
      ),
    createCaptain: (look) => call('/api/v1/captain', { method: 'POST', body: { look } }, captainEnvelope),
    setLook: (look) => call('/api/v1/captain/look', { method: 'PUT', body: { look } }, captainEnvelope),
    setGuide: (enabled) => call('/api/v1/captain/guide', { method: 'PUT', body: { enabled } }, captainEnvelope),
    berth: (request) => call('/api/v1/captain/berth', { method: 'POST', body: request }, captainEnvelope),
    trade: (command) => call('/api/v1/economy/trades', { method: 'POST', body: command }, commandAnswer),
    transfer: (command) => call('/api/v1/economy/transfers', { method: 'POST', body: command }, commandAnswer),
    yardOrder: (command) => call('/api/v1/economy/shipyard/orders', { method: 'POST', body: command }, commandAnswer),
    onSessionExpired(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
