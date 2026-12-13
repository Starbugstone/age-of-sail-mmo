// Small statistics helpers for the sync trial reports.

/** Percentile by linear interpolation between closest ranks. p in [0, 100]. NaN for no values. */
export function percentile(values, p) {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (Math.min(Math.max(p, 0), 100) / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

const round = (value, digits = 3) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : null);

export function summarize(values, digits = 3) {
  if (values.length === 0) return { n: 0, min: null, p50: null, p95: null, max: null, mean: null };
  return {
    n: values.length,
    min: round(Math.min(...values), digits),
    p50: round(percentile(values, 50), digits),
    p95: round(percentile(values, 95), digits),
    max: round(Math.max(...values), digits),
    mean: round(values.reduce((s, v) => s + v, 0) / values.length, digits),
  };
}

/** Request latencies and failures per endpoint, plus counted events. */
export class Metrics {
  latencies = new Map();
  errors = new Map();
  counters = new Map();
  requests = 0;

  record(endpoint, ms, status, code = null) {
    this.requests += 1;
    if (!this.latencies.has(endpoint)) this.latencies.set(endpoint, []);
    this.latencies.get(endpoint).push(ms);
    if (status < 200 || status >= 300) this.count(this.errors, `${endpoint} ${status} ${code ?? '-'}`);
  }

  bump(name, by = 1) {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  count(map, name) {
    map.set(name, (map.get(name) ?? 0) + 1);
  }

  report() {
    const latencyMs = {};
    for (const [endpoint, values] of this.latencies) latencyMs[endpoint] = summarize(values, 1);
    return {
      requests: this.requests,
      latencyMs,
      errors: Object.fromEntries([...this.errors].sort()),
      counters: Object.fromEntries([...this.counters].sort()),
    };
  }
}

/** Deterministic PRNG (mulberry32) so a run's helm script can be repeated with --seed. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
