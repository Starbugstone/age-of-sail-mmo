// JSON-over-HTTP client with one cookie jar per captain. It talks to a single origin, so the jar
// ignores Domain and Path. Requests look same-origin to the API guard: JSON body plus Origin = base URL.

export const wallNow = () => performance.timeOrigin + performance.now();
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

/** Parses one Set-Cookie line. Returns null when it has no name=value pair. */
export function parseSetCookie(line, nowMs = Date.now()) {
  const [pair, ...attributes] = line.split(';');
  const eq = pair.indexOf('=');
  if (eq < 1) return null;
  const cookie = { name: pair.slice(0, eq).trim(), value: pair.slice(eq + 1).trim(), expired: false };
  for (const attribute of attributes) {
    const [rawName, ...rest] = attribute.split('=');
    const name = rawName.trim().toLowerCase();
    const value = rest.join('=').trim();
    if (name === 'max-age' && Number(value) <= 0) cookie.expired = true;
    if (name === 'expires' && Date.parse(value) <= nowMs) cookie.expired = true;
  }
  if (cookie.value === 'deleted') cookie.expired = true;
  return cookie;
}

export class CookieJar {
  #cookies = new Map();

  store(setCookieLines, nowMs = Date.now()) {
    for (const line of setCookieLines) {
      const cookie = parseSetCookie(line, nowMs);
      if (cookie === null) continue;
      if (cookie.expired) this.#cookies.delete(cookie.name);
      else this.#cookies.set(cookie.name, cookie.value);
    }
  }

  header() {
    return [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  get size() {
    return this.#cookies.size;
  }
}

/**
 * post() never throws. A transport failure answers status 0 with code "network".
 * delayMs, when given, is awaited before sending and again after receiving; both count in ms.
 */
export class ApiClient {
  constructor({ baseUrl, jar = new CookieJar(), fetchImpl = fetch, delayMs = null, now = wallNow, timeoutMs = 15000 }) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.jar = jar;
    this.fetchImpl = fetchImpl;
    this.delayMs = delayMs;
    this.now = now;
    this.timeoutMs = timeoutMs;
  }

  async post(path, body) {
    const sentAt = this.now();
    if (this.delayMs) await sleep(this.delayMs());
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json', Origin: this.baseUrl };
    const cookie = this.jar.header();
    if (cookie) headers.Cookie = cookie;
    let status = 0;
    let json = null;
    let retryAfterSec = null;
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      status = response.status;
      this.jar.store(response.headers.getSetCookie?.() ?? []);
      const retryAfter = response.headers.get('Retry-After');
      if (retryAfter !== null && Number.isFinite(Number(retryAfter))) retryAfterSec = Number(retryAfter);
      const text = await response.text();
      try {
        json = text === '' ? null : JSON.parse(text);
      } catch {
        json = { error: { code: 'not_json', message: text.slice(0, 200) } };
      }
    } catch (error) {
      json = { error: { code: 'network', message: String(error?.cause?.code ?? error?.message ?? error) } };
    }
    if (this.delayMs) await sleep(this.delayMs());
    const receivedAt = this.now();
    const ok = status >= 200 && status < 300;
    return { ok, status, body: json, code: ok ? null : (json?.error?.code ?? null), ms: receivedAt - sentAt, sentAt, receivedAt, retryAfterSec };
  }
}
