/**
 * Same-origin JSON transport for SyncClient. Cookie session, JSON body (the API's CSRF guard needs
 * both), and a bound on every request so a stalled server cannot hold the one request in flight.
 */
import type { SyncTransport, TransportResponse } from '@aos/net-sync';
import { answerLost, saysNothing } from '../apiRequest';

export const REQUEST_TIMEOUT_MS = 10_000;

export function fetchTransport(fetchImpl: typeof fetch = fetch, timeoutMs = REQUEST_TIMEOUT_MS): SyncTransport {
  return {
    async post(path: string, body: unknown): Promise<TransportResponse> {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), timeoutMs);
      try {
        const response = await fetchImpl(path, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(body),
          signal: abort.signal,
          // Let an in-flight route save and a leave request outlive a closing tab.
          keepalive: path.endsWith('/leave') || path.endsWith('/voyage'),
        });
        const text = await response.text();
        let parsed: unknown = null;
        try {
          parsed = text === '' ? null : JSON.parse(text);
        } catch {
          parsed = null;
        }
        if (saysNothing(response.status, parsed)) answerLost();
        return { status: response.status, body: parsed };
      } catch (e) {
        answerLost();
        throw e;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
