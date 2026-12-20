/** Page-clock measurements across two contexts on one machine. All times
 * are local epoch milliseconds. Add the delay on both legs of a request. */
export interface Observation {
  clicks: { t: number; onTarget: boolean; reading: string }[];
  frames: { seq: number; incoming: boolean; landed: boolean; t: number; label: string }[];
  hidden: number;
}

export function observeDuel(delay: number) {
  const wait = () => new Promise((resolve) => setTimeout(resolve, delay));
  const dispatch = window.fetch;
  if (delay)
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input.toString(), location.href).pathname;
      if (!path.startsWith('/api/v1/movement/')) return dispatch(input, init);
      await wait();
      const response = await dispatch(input, init);
      await wait();
      return response;
    };
  const observations: Observation = { clicks: [], frames: [], hidden: 0 };
  const clock = () => performance.timeOrigin + performance.now();
  (window as Window & { duelTrial?: Observation }).duelTrial = observations;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) observations.hidden++;
  });
  document.addEventListener(
    'click',
    (e) => {
      if (!(e.target instanceof Element) || !e.target.closest('[data-testid="duel-fire"]')) return;
      const aim = document.querySelector<HTMLElement>('[data-testid="duel-aim"]');
      observations.clicks.push({
        t: clock(),
        onTarget: aim?.dataset.aligned === 'true',
        reading: aim?.innerText ?? '',
      });
    },
    true,
  );
  // Acknowledge only a visible, labelled change which passed a paint boundary.
  // Never treat HTTP completion, disabled controls or a hidden page as a result.
  const seen = new Set<string>();
  function frame() {
    if (!document.hidden)
      for (const badge of document.querySelectorAll<HTMLElement>('[data-volley]')) {
        const seq = Number(badge.dataset.volley);
        const landed = badge.dataset.landed === 'true';
        const key = seq + '-' + String(landed);
        if (seen.has(key) || !badge.getClientRects().length) continue;
        seen.add(key);
        const label = badge.innerText;
        const incoming = badge.dataset.incoming === 'true';
        requestAnimationFrame(() => {
          if (!document.hidden) observations.frames.push({ seq, label, incoming, landed, t: clock() });
        });
      }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
export function duelObservations() {
  return (window as Window & { duelTrial?: Observation }).duelTrial!;
}
