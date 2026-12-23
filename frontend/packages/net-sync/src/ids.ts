/**
 * A fresh 128-bit id in lower-case hex, for a join, a command or a chart pin. `crypto.randomUUID`
 * needs a secure context, and a phone on the LAN opens the lab over plain http.
 */
export function newId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
