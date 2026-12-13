// Server-clock estimate from request timings: the offset of the sample with the lowest round trip.
// No slewing here (the game client's ServerClock adds that); the harness wants the raw estimate.

export class ClockEstimator {
  #samples = [];
  #keep;

  constructor(keep = 8) {
    this.#keep = keep;
  }

  /** All three in milliseconds: local send time, server time in the answer, local receive time. */
  addSample(sentMs, serverMs, receivedMs) {
    if (!Number.isFinite(serverMs) || receivedMs < sentMs) return;
    this.#samples.push({ rttMs: receivedMs - sentMs, offsetMs: serverMs - (sentMs + receivedMs) / 2 });
    if (this.#samples.length > this.#keep) this.#samples.shift();
  }

  #best() {
    let best = null;
    for (const sample of this.#samples) if (best === null || sample.rttMs <= best.rttMs) best = sample;
    return best;
  }

  get sampleCount() {
    return this.#samples.length;
  }

  /** Server time minus local time. 0 until the first sample. */
  get offsetMs() {
    return this.#best()?.offsetMs ?? 0;
  }

  /** Round trip of the sample in use; the offset error is at most half of it. */
  get rttMs() {
    return this.#best()?.rttMs ?? null;
  }

  serverNow(localMs) {
    return localMs + this.offsetMs;
  }
}
