/**
 * Timed model of one tab that only polls: lease, heartbeat and plan renewal, in whole seconds
 * with the values of shared/data/sailing/movement.json. The tab's successful syncs arrive `gap`
 * seconds apart, any gap from `gaps` at each step.
 *
 * The rules are MovementService::sync and Planner::limit. A plan runs to
 * min(now + segmentMaxMs, leaseUntil). A sync reissues it when it ends within renewWithinMs,
 * which renews the lease, unless the new plan would end no later than the stored one. A sync
 * that did not reissue renews the lease alone once leaseHeartbeatMs has passed. Every renewal
 * is one row write and every row write is a renewal.
 *
 * Options that leave the server's rules:
 *   aground: true            the plan stopped at the coast or the edge and is never reissued
 *                            (the server does this too; only the heartbeat renews the lease).
 *   clipAtWeatherStep: true  the old Planner, which also ended plans at the next weather step,
 *                            every `wxS` seconds. Kept as a counterexample.
 *   skipFutileReissue: false the old sync, which wrote a reissue even when it extended nothing.
 */
import { readFileSync } from 'node:fs';
import { explore } from './explore.mjs';

const movement = JSON.parse(readFileSync(new URL('../../shared/data/sailing/movement.json', import.meta.url), 'utf8'));

function wholeSeconds(key) {
  const ms = movement[key];
  if (!Number.isInteger(ms) || ms <= 0 || ms % 1000 !== 0) {
    throw new Error(`movement.json ${key} must be a whole number of seconds for this model, got ${ms}`);
  }
  return ms / 1000;
}

export const TUNING = Object.freeze({
  leaseS: wholeSeconds('leaseMs'),
  segS: wholeSeconds('segmentMaxMs'),
  renewS: wholeSeconds('renewWithinMs'),
  hbS: wholeSeconds('leaseHeartbeatMs'),
  pollS: wholeSeconds('pollMs'),
  hiddenPollS: wholeSeconds('hiddenPollMs'),
  intentMinIntervalMs: movement.intentMinIntervalMs,
  /** DEFAULT_MAX_BACKOFF_MS in frontend/packages/net-sync/src/syncClient.ts; not in movement.json. */
  maxBackoffS: 30,
});

const DEFAULTS = Object.freeze({ wxS: 0, joinAfterWeatherStepS: 0, aground: false, clipAtWeatherStep: false, skipFutileReissue: true });

export function syncOnce(state, gap, cfg) {
  const s = { ...state };
  const facts = { expired: false, stallS: 0, reissued: false, futile: false, writes: 0, writeIntervalS: 0 };
  s.sinceRenew += gap;
  s.leaseRem -= gap;
  if (!cfg.aground) s.planRem -= gap;
  if (cfg.clipAtWeatherStep) s.wxRem = ((((s.wxRem - gap) % cfg.wxS) + cfg.wxS - 1) % cfg.wxS) + 1;
  if (s.leaseRem <= 0) {
    facts.expired = true;
    return { state: s, facts };
  }
  facts.stallS = Math.min(gap, Math.max(0, -s.planRem));
  s.planRem = Math.max(s.planRem, 0);
  const renewLease = () => {
    facts.writes += 1;
    facts.writeIntervalS = s.sinceRenew;
    s.leaseRem = cfg.leaseS;
    s.sinceRenew = 0;
  };
  if (!cfg.aground && s.planRem <= cfg.renewS) {
    const end = Math.min(cfg.segS, cfg.leaseS, cfg.clipAtWeatherStep ? s.wxRem : Infinity);
    facts.futile = end <= s.planRem;
    if (!(facts.futile && cfg.skipFutileReissue)) {
      facts.reissued = true;
      s.planRem = end;
      renewLease();
    }
  }
  if (!facts.reissued && s.sinceRenew >= cfg.hbS) renewLease();
  return { state: s, facts };
}

export function joinedState(cfg, wxRem = cfg.wxS) {
  const clip = cfg.clipAtWeatherStep;
  return {
    sinceRenew: 0,
    leaseRem: cfg.leaseS,
    planRem: cfg.aground ? 0 : Math.min(cfg.segS, cfg.leaseS, clip ? wxRem : Infinity),
    wxRem: clip ? wxRem : 0,
  };
}

function configure(options) {
  const cfg = { ...TUNING, ...DEFAULTS, ...options };
  if (cfg.clipAtWeatherStep && !(cfg.wxS > 0)) throw new Error('clipAtWeatherStep needs wxS');
  return cfg;
}

/**
 * Every reachable (lease, plan, heartbeat) phase for syncs spaced by any of `gaps`.
 *
 * `minLeaseAtArrivalS` is the least lease left when a sync arrives. If that sync and the ones
 * after it fail instead, the captain stays on rosters as long as a sync succeeds less than
 * that many seconds later: it is the outage the lease survives, counted from the first failed
 * request. `minLeaseAfterSyncS` is the same counted from the last successful one.
 */
export function exploreLease(options) {
  const cfg = configure(options);
  const seen = {
    minLeaseAtArrivalS: Infinity,
    minLeaseAfterSyncS: cfg.leaseS,
    maxStallS: 0,
    minWriteIntervalS: Infinity,
    maxWriteIntervalS: 0,
    maxWritesPerSync: 0,
  };
  const result = explore({
    initial: joinedState(cfg, cfg.clipAtWeatherStep ? cfg.wxS - cfg.joinAfterWeatherStepS : 0),
    next: (state) => {
      if (state.expired) return [];
      return cfg.gaps.map((gap) => {
        const { state: after, facts } = syncOnce(state, gap, cfg);
        const violations = [];
        if (facts.expired) {
          violations.push('LeaseSurvivesPolling');
          return { label: `sync ${gap} s later -> lease_expired`, state: { expired: true }, violations };
        }
        seen.minLeaseAtArrivalS = Math.min(seen.minLeaseAtArrivalS, state.leaseRem - gap);
        seen.minLeaseAfterSyncS = Math.min(seen.minLeaseAfterSyncS, after.leaseRem);
        seen.maxStallS = Math.max(seen.maxStallS, facts.stallS);
        seen.maxWritesPerSync = Math.max(seen.maxWritesPerSync, facts.writes);
        if (facts.writes > 0) {
          seen.minWriteIntervalS = Math.min(seen.minWriteIntervalS, facts.writeIntervalS);
          seen.maxWriteIntervalS = Math.max(seen.maxWriteIntervalS, facts.writeIntervalS);
        }
        if (facts.stallS > 0 && !cfg.aground) violations.push('ShipNeverStopsWhilePolling');
        if (facts.futile && facts.reissued) violations.push('ReissueExtendsThePlan');
        const did = facts.reissued ? `plan reissued, ends in ${after.planRem} s` : `plan ends in ${after.planRem} s`;
        const stall = facts.stallS > 0 && !cfg.aground ? `, ship stood still ${facts.stallS} s` : '';
        return {
          label: `sync ${gap} s later: lease ${after.leaseRem} s, ${did}${facts.futile ? ' (no later than before)' : ''}${stall}`,
          state: after,
          violations,
        };
      });
    },
  });
  return { ...result, ...seen };
}

/** The largest n for which syncs spaced by any whole gap from 1 to n s never break `invariant`. */
export function largestGapKeeping(invariant, options = {}) {
  const limit = 2 * { ...TUNING, ...options }.leaseS;
  for (let n = 1; n <= limit; n += 1) {
    const gaps = Array.from({ length: n }, (_, i) => i + 1);
    if (exploreLease({ ...options, gaps }).violations.has(invariant)) return n - 1;
  }
  throw new Error(`${invariant} still holds at gaps up to ${limit} s`);
}

/**
 * Seconds after the first failed request at which the retries go out, up to `untilS`. Round
 * trips and request timeouts only push them later.
 *
 * SyncClient.fail waits pollMs * 2^n, capped at `maxBackoffS`, after the n-th failure in a row.
 * `leaseLeftS` with `leaseMarginS` is SyncClient's lease cap (LEASE_RETRY_MARGIN_MS): while
 * the lease is live, a retry never waits past `leaseMarginS` before its end.
 */
export function retryOffsetsS(untilS, { pollS = TUNING.pollS, maxBackoffS = TUNING.maxBackoffS, leaseLeftS = null, leaseMarginS = 2 } = {}) {
  const offsets = [0];
  for (let n = 0; offsets.at(-1) < untilS; n += 1) {
    const last = offsets.at(-1);
    let next = last + Math.min(pollS * 2 ** n, maxBackoffS);
    if (leaseLeftS !== null && last < leaseLeftS - leaseMarginS) next = Math.min(next, leaseLeftS - leaseMarginS);
    offsets.push(next);
  }
  return offsets;
}

/**
 * The longest outage, in whole seconds from the first failed request, that a tab with
 * `leaseLeftS` at that request outlives: the first retry after the outage must still find the
 * lease live. `leaseAware: false` is the client before the lease cap, kept as a counterexample.
 */
export function longestOutageSurvivedS(leaseLeftS, { leaseAware = true, ...options } = {}) {
  const offsets = retryOffsetsS(leaseLeftS, { ...options, leaseLeftS: leaseAware ? leaseLeftS : null });
  return Math.max(...offsets.filter((at) => at < leaseLeftS));
}

/** Row writes per minute for a tab polling every `pollS` over `minutes`. */
export function writesPerMinute(options, pollS = TUNING.pollS, minutes = 30) {
  const cfg = configure(options);
  let state = joinedState(cfg);
  let writes = 0;
  for (let t = pollS; t <= minutes * 60; t += pollS) {
    const { state: after, facts } = syncOnce(state, pollS, cfg);
    if (facts.expired) throw new Error('lease expired in a steady poll');
    writes += facts.writes;
    state = after;
  }
  return writes / minutes;
}

/**
 * SyncClient.pump priority while the helm keeps turning (a fresh order is always pending), one
 * request in flight. `pollFirstWhenOverdue: true` is the client as built; false is the earlier
 * intents-before-polls order. Returns how many polls got through.
 */
export function pollsWhileSteering({ rttMs, durationMs, intentMinIntervalMs = TUNING.intentMinIntervalMs, pollMs = TUNING.pollS * 1000, pollFirstWhenOverdue = false }) {
  let now = 0;
  let lastIntentAt = -Infinity;
  let pollBase = 0;
  let polls = 0;
  let longestGapMs = 0;
  while (now < durationMs) {
    const intentDue = lastIntentAt + intentMinIntervalMs;
    const pollDue = pollBase + pollMs;
    const pollFirst = pollFirstWhenOverdue && now >= pollDue;
    if (now >= intentDue && !pollFirst) {
      lastIntentAt = now;
      now += rttMs;
    } else if (now >= pollDue) {
      now += rttMs;
      polls += 1;
      pollBase = now;
    } else {
      now = Math.min(intentDue, pollDue);
    }
    longestGapMs = Math.max(longestGapMs, now - pollBase);
  }
  return { polls, longestGapMs };
}
