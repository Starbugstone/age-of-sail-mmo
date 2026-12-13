/**
 * Model checks for docs/movement-sync.md. Run: node --test tools/sync-model/
 *
 * "COUNTEREXAMPLE" tests pass while the named variant still breaks the named invariant; the ones
 * about the server or the client as built print their shortest trace. When that is fixed, the
 * test fails and should be turned into a plain invariant test. Variants that are no longer the
 * code (no joinId, the first join rule, weather clipping, a short heartbeat) stay as regression
 * counterexamples.
 *
 * Each protocol exploration runs in a worker thread (explore-worker.mjs), several at a time.
 *
 * Tuning comes from shared/data/sailing/movement.json. Expected values are written as formulas
 * of it where one exists; the doc's figures are quoted as DOC_* constants.
 */
import assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import { describe, test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { formatTrace } from './explore.mjs';
import {
  exploreLease,
  largestGapKeeping,
  longestOutageSurvivedS,
  pollsWhileSteering,
  retryOffsetsS,
  TUNING,
  writesPerMinute,
} from './lease-model.mjs';
import { SPEC } from './protocol-model.mjs';

const SMALL_CLOCK = { LEASE: 2, SEG: 1, RENEW: 0, HB: 1 };
const TWO_TABS = { ...SMALL_CLOCK, steers: 0, maxEpoch: 4, maxRev: 4 };
const TWO_TABS_ONE_ORDER = { ...SMALL_CLOCK, maxEpoch: 3, maxRev: 4 };
const TWO_TABS_REAL_RATIOS = { steers: 0, maxEpoch: 3, maxRev: 4 };
const TWO_TABS_REJOIN = { ...SMALL_CLOCK, steers: 0, rejoins: 1, maxEpoch: 3, maxRev: 4 };
const ONE_TAB_RETRIES = { ...SMALL_CLOCK, tabs: 1, steers: 2, dups: 1, maxEpoch: 3, maxRev: 5 };
const ONE_TAB_OBSERVED = { ...SMALL_CLOCK, tabs: 1, observer: true, maxEpoch: 3, maxRev: 5 };
const ONE_TAB_REJOIN = { ...SMALL_CLOCK, tabs: 1, leaves: 1, rejoins: 1, maxEpoch: 3, maxRev: 5 };
const ONE_TAB_TINY = { ...SMALL_CLOCK, tabs: 1, maxEpoch: 2, maxRev: 3 };

/** SPEC.joinFix other than the server's rule: the rule the server had first, and a client without joinId. */
const FIRST_RULE = { joinFix: 'newEpochWhenLeaseDead' };
const NO_JOIN_ID = { joinFix: false };

const JOIN_DEFECTS = ['AbandonedJoinNeverTakesOver', 'NeverSupersededByItself'];
const REJOIN_DEFECTS = ['AutoRejoinNeverSteals', 'NoEpochPingPong'];

const WORKERS = Math.max(1, Math.min(availableParallelism() - 1, 6));
let running = 0;
const waiting = [];

async function exploreInWorker(cfg) {
  if (running >= WORKERS) await new Promise((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./explore-worker.mjs', import.meta.url), { workerData: cfg });
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', (code) => reject(new Error(`explore worker exited with code ${code} and no result`)));
    });
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

async function check(t, options) {
  const cfg = { ...SPEC, ...options };
  const result = await exploreInWorker(cfg);
  result.violations = new Map(result.violations);
  assert.equal(result.truncated, false, 'state space must be explored completely');
  t.diagnostic(`${result.states} states, ${result.transitions} transitions, depth ${result.depth}`);
  return result;
}

const broken = (result) => [...result.violations.keys()].sort();

function showTrace(t, result, name) {
  assert.ok(result.violations.has(name), `expected a counterexample for ${name}`);
  t.diagnostic(`${name}:\n${formatTrace(result.violations.get(name))}`);
}

describe('protocol', { concurrency: true }, () => {
  test('two tabs: only a late first join of another tab can still take over', async (t) => {
    const result = await check(t, TWO_TABS);
    assert.deepEqual(broken(result), ['AbandonedJoinNeverTakesOver']);
    showTrace(t, result, 'AbandonedJoinNeverTakesOver');
  });

  test('COUNTEREXAMPLE: two tabs, no joinId: joins are not idempotent and a re-join can steal', async (t) => {
    const result = await check(t, { ...TWO_TABS, ...NO_JOIN_ID });
    assert.deepEqual(broken(result), [...JOIN_DEFECTS, ...REJOIN_DEFECTS].sort());
    for (const name of [...JOIN_DEFECTS, ...REJOIN_DEFECTS]) showTrace(t, result, name);
  });

  test('COUNTEREXAMPLE: first join rule (a new epoch whenever the lease is dead): a duplicate join that lands after the lease ended supersedes its own tab', async (t) => {
    const result = await check(t, { ...TWO_TABS, ...FIRST_RULE });
    assert.deepEqual(broken(result), JOIN_DEFECTS);
    showTrace(t, result, 'NeverSupersededByItself');
    assert.deepEqual(broken(await check(t, { ...ONE_TAB_RETRIES, ...FIRST_RULE })), ['NeverSupersededByItself']);
  });

  test('two tabs and a helm order: intents stay with one tab', async (t) => {
    assert.deepEqual(broken(await check(t, TWO_TABS_ONE_ORDER)), ['AbandonedJoinNeverTakesOver']);
  });

  test('COUNTEREXAMPLE: two tabs and a helm order, no joinId: same join defects, intents stay with one tab', async (t) => {
    assert.deepEqual(broken(await check(t, { ...TWO_TABS_ONE_ORDER, ...NO_JOIN_ID })), [...JOIN_DEFECTS, 'AutoRejoinNeverSteals'].sort());
  });

  test('two tabs at the movement.json clock ratios (lease 5, plan 3, renew 1, heartbeat 2 ticks)', async (t) => {
    assert.deepEqual(broken(await check(t, TWO_TABS_REAL_RATIOS)), ['AbandonedJoinNeverTakesOver']);
  });

  test('COUNTEREXAMPLE: two tabs at the movement.json clock ratios, no joinId', async (t) => {
    assert.deepEqual(broken(await check(t, { ...TWO_TABS_REAL_RATIOS, ...NO_JOIN_ID })), [...JOIN_DEFECTS, 'AutoRejoinNeverSteals'].sort());
  });

  test('one tab, retried and duplicated intents: every invariant holds', async (t) => {
    assert.deepEqual(broken(await check(t, ONE_TAB_RETRIES)), []);
  });

  test('COUNTEREXAMPLE: one tab, no joinId, is told it was superseded by its own abandoned join', async (t) => {
    assert.deepEqual(broken(await check(t, { ...ONE_TAB_RETRIES, ...NO_JOIN_ID })), ['NeverSupersededByItself']);
  });

  test('manual re-join: a player who leaves and presses join again, one tab: every invariant holds', async (t) => {
    assert.deepEqual(broken(await check(t, ONE_TAB_REJOIN)), []);
    assert.deepEqual(broken(await check(t, { ...ONE_TAB_REJOIN, leaves: 0, steers: 0, rejoins: 2 })), []);
  });

  test('manual re-join, two tabs: nothing beyond the late first join of another tab', async (t) => {
    assert.deepEqual(broken(await check(t, TWO_TABS_REJOIN)), ['AbandonedJoinNeverTakesOver']);
  });

  test('COUNTEREXAMPLE: a client that polls on after a join answer with a dead lease can be superseded by its own earlier re-join', async (t) => {
    const result = await check(t, { ...ONE_TAB_REJOIN, rejoinOnDeadJoin: false });
    assert.deepEqual(broken(result), ['NeverSupersededByItself']);
    showTrace(t, result, 'NeverSupersededByItself');
  });

  test('observer: plans arrive in order and never show motion past the lease', async (t) => {
    assert.deepEqual(broken(await check(t, ONE_TAB_OBSERVED)), []);
  });

  test('COUNTEREXAMPLE: after leave, an observer draws the ship sailing on until its next poll', async (t) => {
    const result = await check(t, { ...ONE_TAB_OBSERVED, leaves: 1 });
    assert.deepEqual(broken(result), ['ObserverNeverSeesMotionPastLease']);
    showTrace(t, result, 'ObserverNeverSeesMotionPastLease');
  });

  test('COUNTEREXAMPLE: checking the lease before the epoch tells a superseded tab to join again', async (t) => {
    const result = await check(t, { ...TWO_TABS, ...NO_JOIN_ID, maxEpoch: 3, checkOrder: 'leaseFirst' });
    showTrace(t, result, 'SupersededTabNeverToldToRejoin');
  });

  test('resumeEpoch makes the check order harmless: a superseded tab cannot take the ship back', async (t) => {
    const result = await check(t, { ...TWO_TABS, maxEpoch: 3, checkOrder: 'leaseFirst' });
    assert.deepEqual(broken(result), ['AbandonedJoinNeverTakesOver', 'SupersededTabNeverToldToRejoin']);
  });

  test('COUNTEREXAMPLE: answering stale before checking the lease reports a dead session as healthy', async (t) => {
    const result = await check(t, { ...ONE_TAB_TINY, staleBeforeLease: true });
    assert.deepEqual(broken(result), ['StaleAnswerOnlyWhileLeaseLive']);
  });

  const mutants = {
    planIgnoresLease: 'PlanWithinLease',
    joinEvaluatesAtNow: 'ContinuityAndFrozenResume',
    seqStrictlyLess: 'RetryNeverAcceptedTwice',
  };
  for (const [mutation, invariant] of Object.entries(mutants)) {
    test(`the checker catches a deliberately broken server: ${mutation}`, async (t) => {
      const result = await check(t, { ...ONE_TAB_TINY, SEG: 3, steers: 2, dups: 1, mutation });
      assert.deepEqual(broken(result), [invariant]);
    });
  }
});

const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);
const { leaseS, segS, renewS, hbS, pollS, hiddenPollS } = TUNING;
/** docs/movement-sync.md, Outage tolerance. */
const DOC_VISIBLE_TOLERANCE_S = 27;
const DOC_HIDDEN_TOLERANCE_S = 20;
/** A ship under way and one stopped at the coast, whose lease only the heartbeat renews. */
const SHIPS = { moving: {}, aground: { aground: true } };
const brokenLease = (result) => [...result.violations.keys()].sort();

test('lease: polling when visible or hidden never lets the lease or the plan run out', (t) => {
  const cadences = { visible: [[pollS], upTo(pollS), [pollS, pollS + 1]], hidden: [[hiddenPollS], upTo(hiddenPollS)] };
  for (const [ship, options] of Object.entries(SHIPS)) {
    for (const [tab, sets] of Object.entries(cadences)) {
      for (const gaps of sets) {
        const result = exploreLease({ ...options, gaps });
        assert.deepEqual(brokenLease(result), [], `${ship}, ${tab}, gaps ${gaps}`);
        assert.ok(result.maxWritesPerSync <= 1);
        t.diagnostic(`${ship} ship, ${tab} tab, sync gaps ${gaps.join('/')} s: least lease at a sync ${result.minLeaseAtArrivalS} s`);
      }
    }
  }
});

test('outage tolerance: the lease left at any poll is at least what the doc states for a visible and a hidden tab', (t) => {
  // Worst case: a sync lands one second short of the heartbeat, and the next one is lost.
  const worstS = (gapS) => leaseS - (hbS - 1) - gapS;
  const measured = {};
  for (const [tab, gapS, docS] of [['visible', pollS, DOC_VISIBLE_TOLERANCE_S], ['hidden', hiddenPollS, DOC_HIDDEN_TOLERANCE_S]]) {
    for (const [ship, options] of Object.entries(SHIPS)) {
      const result = exploreLease({ ...options, gaps: upTo(gapS) });
      measured[`${tab} ${ship}`] = result.minLeaseAtArrivalS;
      assert.ok(result.minLeaseAtArrivalS >= docS, `${tab} ${ship}: ${result.minLeaseAtArrivalS} s`);
    }
    assert.equal(measured[`${tab} aground`], worstS(gapS));
    assert.ok(measured[`${tab} moving`] >= measured[`${tab} aground`]);
    // The doc's figure assumes syncs no further apart than the poll interval: one second of
    // round trip or timer slack takes one second off, and for the hidden tab that goes below it.
    const late = exploreLease({ aground: true, gaps: upTo(gapS + 2) }).minLeaseAtArrivalS;
    assert.equal(late, worstS(gapS + 2));
  }
  assert.ok(worstS(hiddenPollS + 2) < DOC_HIDDEN_TOLERANCE_S);
  t.diagnostic(`least lease left when a poll arrives, whole seconds: ${JSON.stringify(measured)}`);
  t.diagnostic(`doc: visible ${DOC_VISIBLE_TOLERANCE_S} s, hidden ${DOC_HIDDEN_TOLERANCE_S} s`);
});

test('largest sync gap: the ship keeps moving up to renewWithinMs + 1 s apart, and the lease outlives any gap it is not renewed across', (t) => {
  const moving = largestGapKeeping('ShipNeverStopsWhilePolling');
  const lease = largestGapKeeping('LeaseSurvivesPolling');
  const leaseAground = largestGapKeeping('LeaseSurvivesPolling', { aground: true });
  t.diagnostic(`largest gap between syncs, any mix of gaps up to it: ship never stops ${moving} s, lease survives ${lease} s moving and ${leaseAground} s aground`);
  // The last sync that leaves the plan alone comes segS - renewS - 1 s after a reissue.
  assert.equal(moving, renewS + 1);
  assert.equal(lease, leaseS - 1 - (segS - renewS - 1));
  assert.equal(leaseAground, leaseS - 1 - (hbS - 1));
  assert.ok(lease < leaseS && leaseAground < leaseS, 'the tolerance is never the whole lease');
  const stopped = exploreLease({ gaps: upTo(moving + 1) });
  assert.deepEqual(brokenLease(stopped), ['ShipNeverStopsWhilePolling']);
  t.diagnostic(`ShipNeverStopsWhilePolling:\n${formatTrace(stopped.violations.get('ShipNeverStopsWhilePolling'))}`);
  for (const [ship, options, n] of [['moving', {}, lease], ['aground', { aground: true }, leaseAground]]) {
    const lost = exploreLease({ ...options, gaps: upTo(n + 1) });
    t.diagnostic(`LeaseSurvivesPolling, ${ship}:\n${formatTrace(lost.violations.get('LeaseSurvivesPolling'))}`);
  }
});

test('backoff: while the lease is live a retry goes out 2 s before it ends, so the doc tolerance holds; the uncapped ladder did not', (t) => {
  const visibleLeft = exploreLease({ aground: true, gaps: upTo(pollS) }).minLeaseAtArrivalS;
  const hiddenLeft = exploreLease({ aground: true, gaps: upTo(hiddenPollS) }).minLeaseAtArrivalS;
  for (const [leftS, docS] of [[visibleLeft, DOC_VISIBLE_TOLERANCE_S], [hiddenLeft, DOC_HIDDEN_TOLERANCE_S]]) {
    const capped = longestOutageSurvivedS(leftS);
    assert.equal(capped, leftS - 2);
    assert.ok(capped >= docS - 2);
    const offsets = retryOffsetsS(leftS, { leaseLeftS: leftS });
    assert.ok(offsets.includes(leftS - 2), `a retry goes out 2 s before the lease ends: ${offsets}`);
  }
  // COUNTEREXAMPLE: the plain pollMs * 2^n ladder (the client before the cap) drops captains early.
  const visible = longestOutageSurvivedS(visibleLeft, { leaseAware: false });
  const hidden = longestOutageSurvivedS(hiddenLeft, { leaseAware: false });
  t.diagnostic(`uncapped retries go out ${retryOffsetsS(leaseS).join(', ')} s after the first failed request`);
  t.diagnostic(`uncapped: visible ${visibleLeft} s left, outages up to ${visible} s survive; hidden ${hiddenLeft} s left, up to ${hidden} s`);
  assert.ok(visible < DOC_VISIBLE_TOLERANCE_S && hidden < DOC_HIDDEN_TOLERANCE_S);
});

test('weather steps: plans are not cut at a step, so the ship does not stop there and no reissue is futile', (t) => {
  for (const joinAfterWeatherStepS of [0, 1, 30, 59]) {
    assert.deepEqual(brokenLease(exploreLease({ gaps: [pollS], wxS: 60, joinAfterWeatherStepS })), []);
  }
  // The old Planner, for the record: the stall came from the cut, not from the futile writes.
  const clipped = { gaps: [pollS], wxS: 60, joinAfterWeatherStepS: 1, clipAtWeatherStep: true };
  const old = exploreLease({ ...clipped, skipFutileReissue: false });
  assert.deepEqual(brokenLease(old), ['ReissueExtendsThePlan', 'ShipNeverStopsWhilePolling']);
  const skipping = exploreLease(clipped);
  assert.deepEqual(brokenLease(skipping), ['ShipNeverStopsWhilePolling']);
  t.diagnostic(`with plans cut at weather steps the ship would stand still ${skipping.maxStallS} s per step at a ${pollS} s poll`);
});

test('write rate: a moving ship writes once per reissue, a ship aground once per heartbeat', (t) => {
  const reissueEveryS = Math.ceil((segS - renewS) / pollS) * pollS;
  const heartbeatEveryS = Math.ceil(hbS / pollS) * pollS;
  const moving = writesPerMinute({});
  const aground = writesPerMinute({ aground: true });
  const hidden = writesPerMinute({}, hiddenPollS);
  t.diagnostic(`writes/min: ${moving.toFixed(2)} moving, ${aground.toFixed(2)} aground, ${hidden.toFixed(2)} moving in a hidden tab`);
  assert.ok(Math.abs(moving - 60 / reissueEveryS) < 0.05);
  assert.ok(Math.abs(aground - 60 / heartbeatEveryS) < 0.05);
  assert.ok(hidden <= moving);
  // With a round trip the syncs are pollS to pollS + 1 s apart: the doc's "every 18 to 21 s".
  const jitter = exploreLease({ gaps: [pollS, pollS + 1] });
  t.diagnostic(`seconds between writes of a moving ship, sync gaps ${pollS}-${pollS + 1} s: ${jitter.minWriteIntervalS} to ${jitter.maxWriteIntervalS}`);
  assert.equal(jitter.minWriteIntervalS, reissueEveryS);
  assert.equal(jitter.maxWriteIntervalS, segS - renewS - 1 + pollS + 1);
  assert.equal(jitter.maxWritesPerSync, 1);
  // The old tuning, for the record: a heartbeat shorter than the reissue interval doubles the writes.
  const shortHeartbeat = writesPerMinute({ hbS: 10 });
  assert.ok(Math.abs(shortHeartbeat - 2 * moving) < 0.05);
});

test('COUNTEREXAMPLE: intents before polls starve every poll at a 400 ms round trip; the overdue-poll-first order the client uses does not', () => {
  assert.ok(pollsWhileSteering({ rttMs: 150, durationMs: 60_000 }).polls >= 15);
  assert.equal(pollsWhileSteering({ rttMs: 400, durationMs: 60_000 }).polls, 0);
  const fixed = pollsWhileSteering({ rttMs: 400, durationMs: 60_000, pollFirstWhenOverdue: true });
  assert.ok(fixed.polls >= 15 && fixed.longestGapMs <= 2 * pollS * 1000);
});
