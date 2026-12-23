/**
 * Splits a long build into slices, so the page keeps drawing while a town goes up. The returned
 * pause waits for the next frame once a slice is spent, or at once with `now`, and throws when
 * the visit has ended meanwhile.
 */
export function slices(signal: AbortSignal, sliceMs = 8) {
  let from = performance.now();
  return async (now = false) => {
    if (!now && performance.now() - from < sliceMs) return;
    await new Promise(requestAnimationFrame);
    signal.throwIfAborted();
    from = performance.now();
  };
}
