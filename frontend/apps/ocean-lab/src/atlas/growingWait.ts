/**
 * When to send an order again whose answer was lost: at once, then after 20 seconds, and ever more seldom
 * up to every five minutes.
 */
export function growingWait(firstMs = 20_000, mostMs = 300_000) {
  let wait = firstMs;
  let from = -Infinity;
  return {
    over: (nowMs: number) => nowMs >= from,
    /** It goes out now. */
    begin(nowMs: number) {
      from = nowMs + wait;
      wait = Math.min(mostMs, 2 * wait);
    },
  };
}
