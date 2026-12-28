/**
 * The one way the game reads and writes the JSON API outside the movement sync: same headers,
 * a bound on every request, and the sign-in notice on a 401. The caller decides what a refusal says.
 *
 * Reads are kept in this tab's memory with their ETag, so an unchanged answer costs an empty 304
 * (docs/api.md#unchanged-answers). Nothing goes to the browser's disk cache.
 */
import { SESSION_ENDED } from './sessionEvents';

// The demo bundle carries no API path (pages.yml checks it): Vite folds this test.
const api = import.meta.env.MODE === 'demo' ? '' : '/api/v1/';
const KEPT = 24;
/** No order waits longer for its answer. */
export const TIMEOUT_MS = 10_000;

export type ApiAnswer = { readonly status: number; readonly ok: boolean; readonly body: unknown };
export type ApiOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetch?: typeof fetch;
};
type Raw = { status: number; ok: boolean; text: string };

const held = new Map<string, { tag: string; text: string; at: string | null }>();
/** Reads without an answer yet: two views opening together make one request. */
const reading = new Map<string, Promise<Raw>>();

const lost = new Set<() => void>();
/**
 * Told when an order got no answer, none that can be read, or only that the server failed: it may have
 * been carried out all the same, and what its answer would have said is gone. Answers with the way to
 * stop listening.
 */
export function onLostAnswer(reader: () => void) {
  lost.add(reader);
  return () => void lost.delete(reader);
}
export const answerLost = () => lost.forEach((reader) => reader());
/** Whether an order's answer leaves open what became of it. A 204 is empty on purpose. */
export const saysNothing = (status: number, body: unknown) =>
  status >= 500 || (status >= 200 && status < 300 && status !== 204 && body === null);

export function forgetAnswers() {
  held.clear();
  reading.clear();
}

async function exchange(path: string, options: ApiOptions): Promise<Raw> {
  const { method = 'GET', signal, timeoutMs = TIMEOUT_MS, fetch: send = fetch } = options;
  const timeout = AbortSignal.timeout(timeoutMs);
  const known = method === 'GET' ? held.get(path) : undefined;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method !== 'GET') headers['Content-Type'] = 'application/json';
  if (known) headers['If-None-Match'] = `"${known.tag}"`;
  const response = await send(api + path, {
    method,
    headers,
    cache: 'no-store',
    // The API takes state-changing requests as JSON only, so one without a body sends an empty object.
    body: method === 'GET' ? undefined : JSON.stringify(options.body ?? {}),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const at = response.headers.get('X-Server-Time');
  if (response.status === 304 && known) {
    // The same answer at a new time: ages are counted from the server's clock.
    if (at && known.at) known.text = known.text.replaceAll(known.at, at);
    if (at) known.at = at;
    return { status: 200, ok: true, text: known.text };
  }
  if (response.status === 401) {
    forgetAnswers();
    window.dispatchEvent(new Event(SESSION_ENDED));
  }
  const text = await response.text();
  if (method === 'GET') {
    const tag = /^(?:W\/)?"([\w-]+?)(?:-gzip|-br)?"$/.exec(response.headers.get('ETag') ?? '')?.[1];
    held.delete(path);
    if (response.ok && tag) {
      held.set(path, { tag, text, at });
      if (held.size > KEPT) held.delete(held.keys().next().value!);
    }
  }
  return { status: response.status, ok: response.ok, text };
}

/** Rejects when no answer arrived. An answer without readable JSON has a null body. */
export async function apiRequest(path: string, options: ApiOptions = {}): Promise<ApiAnswer> {
  let raw: Promise<Raw> | undefined;
  if ((options.method ?? 'GET') !== 'GET') {
    // A read sent before this order must not answer one made after it.
    reading.clear();
    raw = exchange(path, options).finally(() => reading.clear());
  } else if (options.signal || options.fetch) raw = exchange(path, options);
  else {
    raw = reading.get(path);
    if (!raw) {
      const sent = exchange(path, options).finally(() => {
        if (reading.get(path) === sent) reading.delete(path);
      });
      raw = sent;
      reading.set(path, sent);
    }
  }
  const order = (options.method ?? 'GET') !== 'GET';
  const { status, ok, text } = await raw.catch((e: unknown) => {
    if (order) answerLost();
    throw e;
  });
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    // An empty or broken answer.
  }
  if (order && saysNothing(status, body)) answerLost();
  return { status, ok, body };
}
