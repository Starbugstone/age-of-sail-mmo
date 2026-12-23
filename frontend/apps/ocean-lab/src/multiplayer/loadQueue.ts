/**
 * Runs jobs a few at a time in the order given. A job that takes longer than `patienceMs` goes on
 * by itself and lets the next one start, so one stalled download holds nobody up.
 */
export function createLoadQueue(limit: number, patienceMs: number) {
  const waiting: (() => Promise<void>)[] = [];
  let running = 0;
  function next() {
    if (running >= limit) return;
    const job = waiting.shift();
    if (!job) return;
    running++;
    let held = true;
    const release = () => {
      if (!held) return;
      held = false;
      clearTimeout(timer);
      running--;
      next();
    };
    const timer = setTimeout(release, patienceMs);
    void job().then(release, release);
  }
  return (job: () => Promise<void>) => {
    waiting.push(job);
    next();
  };
}
