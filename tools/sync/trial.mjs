#!/usr/bin/env node
// Headless movement-sync trial against a running API (docs/movement-sync.md#headless-trial-harness).
//   node tools/sync/trial.mjs two  [--base URL] [--latency-ms X --jitter-ms Y]
//   node tools/sync/trial.mjs load --captains N --seconds S [--latency-ms X --jitter-ms Y]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { signIn, signInCaptains } from './accounts.mjs';
import { Captain } from './captain.mjs';
import { sleep, wallNow } from './http.mjs';
import { PlanStream, evaluatePlan, planProblems, poseGap, radToDeg, viewGap } from './plan.mjs';
import { Metrics, seededRandom, summarize } from './stats.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const REPORT_DIR = `${REPO}frontend/lab-captures/sync-reports/`;
const tuning = JSON.parse(readFileSync(`${REPO}shared/data/sailing/movement.json`, 'utf8'));
const SAILS = { full: 'full', furled: 'furled' };
const FROZEN_POSE_TOLERANCE_M = 0.01;
const FROZEN_HEADING_TOLERANCE_DEG = 0.0001; // Plan starts round headings to six decimal places in radians.
const isLiveCaptain = (entry) => entry?.kind === 'captain' && !('away' in entry);

function parseArgs(argv) {
  const options = {
    scenario: 'two', base: 'http://127.0.0.1:8620', scene: 'sea:mediterranean', hull: 'hero-merchant', captains: 2, seconds: 60,
    'latency-ms': 0, 'jitter-ms': 0, seed: 1, 'compose-project': 'aos-sync', create: true, password: process.env.TRIAL_PASSWORD ?? 'trial-captain-local-only',
  };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith('--')) options.scenario = rest.shift();
  while (rest.length > 0) {
    const flag = rest.shift().replace(/^--/, '');
    if (flag === 'no-create') options.create = false;
    else if (!(flag in options) || rest.length === 0) throw new Error(`unknown or incomplete option --${flag}`);
    else options[flag] = typeof options[flag] === 'number' ? Number(rest.shift()) : rest.shift();
  }
  if (!['two', 'load'].includes(options.scenario)) throw new Error(`unknown scenario ${options.scenario}`);
  return options;
}

/** One-way artificial delay: latency ± jitter, never negative. null when no latency was asked for. */
function delayFor(options, random) {
  if (options['latency-ms'] <= 0 && options['jitter-ms'] <= 0) return null;
  return () => Math.max(0, options['latency-ms'] + (random() * 2 - 1) * options['jitter-ms']);
}

function startPolling(captain, { random = Math.random, jitter = 0, onSync = null, onError = null }) {
  let stopped = false;
  const done = (async () => {
    while (!stopped) {
      await sleep(captain.nextPollMs * (1 + (random() * 2 - 1) * jitter));
      if (stopped) break;
      const response = await captain.sync();
      if (response.ok) onSync?.(response);
      else if ((await onError?.(response)) === 'stop') break;
    }
  })();
  return { stop: () => ((stopped = true), done) };
}

const headingOf = (captain) => Math.round(radToDeg(captain.pose().h)) % 360;
const norm = (deg) => ((Math.round(deg) % 360) + 360) % 360;
const gapSummary = (gaps) => ({ metres: summarize(gaps.map((g) => g.m)), headingDeg: summarize(gaps.map((g) => g.deg)) });

async function runTwo(options, metrics) {
  const checks = [];
  const notes = [];
  const check = (name, pass, detail = '') => checks.push({ name, pass: Boolean(pass), detail: String(detail) });
  const random = seededRandom(options.seed);
  const captainOptions = { password: options.password, baseUrl: options.base, metrics, delayMs: delayFor(options, random) };
  const { captains, created } = await signInCaptains(2, { ...options, composeProject: options['compose-project'], captain: captainOptions });
  let [a, b] = captains;
  const sessionsOfA = [a];

  let phase = 'join';
  const watch = new PlanStream(); // A as B's roster shows it
  const sightings = []; // A's public entry at each successful B poll, including absence
  const atPoll = [];
  const sampled = [];
  const pendingIntents = [];
  const remoteInputDelayMs = [];
  const acceptedLatencyMs = [];
  const rosterLeaks = [];
  const remoteProblems = [];
  const planEnds = {};

  const joinA = await a.join(options.scene, options.hull);
  const joinB = await b.join(options.scene, options.hull);
  check('both captains join', joinA.ok && joinB.ok, `A ${joinA.status} ${joinA.code ?? ''} B ${joinB.status} ${joinB.code ?? ''}`);
  if (!joinA.ok || !joinB.ok) return { checks, notes, created, aborted: 'join failed', lastBodies: [joinA.body, joinB.body] };
  const actorId = a.actorId;

  const onBSync = (response) => {
    const matches = b.roster.filter((e) => e.actorId === actorId);
    if (matches.length > 1) remoteProblems.push('duplicate roster entry for A');
    const [entry] = matches;
    sightings.push({ serverTimeMs: response.body.serverTimeMs, sentAt: response.sentAt, entry });
    if (!entry) return;
    if (entry.plan?.actorId !== actorId) remoteProblems.push('roster plan belongs to a different actor');
    for (const field of ['email', 'ip', 'intent', 'userId', 'captainId', 'voyage']) if (field in entry || field in (entry.plan ?? {})) rosterLeaks.push(field);
    if (entry.plan?.legs?.some((leg) => 'drive' in leg)) rosterLeaks.push('drive');
    for (const problem of planProblems(entry.plan)) remoteProblems.push(problem);
    const seenAt = b.serverNow(response.receivedAt);
    const result = watch.accept(entry.plan, seenAt);
    if (result.kind === 'newer') result.change.phase = phase;
    while (pendingIntents.length > 0 && (watch.plan.epoch > pendingIntents[0].epoch || (watch.plan.epoch === pendingIntents[0].epoch && watch.plan.rev >= pendingIntents[0].rev))) {
      remoteInputDelayMs.push(response.receivedAt - pendingIntents.shift().sentAt);
    }
    if (a.plan) atPoll.push({ phase, ...viewGap(a.plan, a.serverNow(response.receivedAt), watch.plan, seenAt) });
  };
  const sampler = setInterval(() => {
    if (!a.plan || !watch.plan || !sightings.at(-1)?.entry) return;
    const local = wallNow();
    sampled.push({ phase, ...viewGap(a.plan, a.serverNow(local), watch.plan, b.serverNow(local)) });
  }, 200);
  const noteEnd = (response) => {
    const end = response.body?.plan?.end;
    if (end) planEnds[end] = (planEnds[end] ?? 0) + 1;
  };
  let pollA = startPolling(a, { onSync: noteEnd });
  const pollB = startPolling(b, { onSync: onBSync });

  // Neither trial captain sets an offline voyage. The nearby ship remains in
  // the roster, held at its last authorised pose, while its captain is away.
  const checkAway = (label, polls, plan, stoppedAt) => {
    const away = polls.filter(({ entry }) => entry?.kind === 'captain' && entry.away === true &&
      entry.plan.epoch === plan.epoch && !('town' in entry) && !('hailing' in entry));
    check(`B sees only A's away ship after ${label}`, polls.length > 0 && away.length === polls.length, `${away.length}/${polls.length} polls`);
    const expected = evaluatePlan(plan, stoppedAt);
    const gaps = away.map(({ entry, serverTimeMs }) => {
      const pose = evaluatePlan(entry.plan, serverTimeMs);
      return { ...poseGap(expected, pose), stopped: entry.plan.endMs <= stoppedAt && !pose.moving && pose.v === 0 };
    });
    check(`A's ship stays at the authorised pose after ${label}`, gaps.length > 0 && gaps.every((g) =>
      g.stopped && g.m < FROZEN_POSE_TOLERANCE_M && g.deg < FROZEN_HEADING_TOLERANCE_DEG), JSON.stringify(gapSummary(gaps)));
  };

  const steer = async (label, intent, holdSec) => {
    phase = label;
    const response = await a.intent(intent);
    const accepted = response.ok && response.body.outcome === 'accepted';
    check(`intent accepted: ${label}`, accepted, `${response.status} ${response.code ?? response.body?.outcome}`);
    if (accepted) {
      acceptedLatencyMs.push(response.ms);
      pendingIntents.push({ epoch: response.body.plan.epoch, rev: response.body.plan.rev, sentAt: response.sentAt });
      noteEnd(response);
    }
    await sleep(holdSec * 1000);
    return response;
  };

  try {
    phase = 'settle';
    await sleep(2 * tuning.pollMs + 1000);
    check('B sees A live in its roster', isLiveCaptain(sightings.at(-1)?.entry), `${sightings.length} syncs`);
    check('A sees B live in its roster', a.roster.some((e) => e.actorId === b.actorId && isLiveCaptain(e)), `roster ${a.roster.length}`);

    // Scripted helm.
    const startHeading = headingOf(a);
    await steer('straight', { headingDeg: startHeading, sails: SAILS.full }, 12);
    await steer('turn 90 starboard', { headingDeg: norm(startHeading + 90), sails: SAILS.full }, 15);
    const windFrom = a.plan.wind?.fromDeg ?? a.wind?.fromDeg ?? 0;
    await steer('close-hauled before tack', { headingDeg: norm(windFrom + 50), sails: SAILS.full }, 12);
    await steer('tack through the wind', { headingDeg: norm(windFrom - 50), sails: SAILS.full }, 15);
    const beforeFurl = a.pose().v;
    await steer('furl to stop', { headingDeg: norm(windFrom - 50), sails: SAILS.furled }, 15);
    const afterFurl = a.pose().v;
    check('furling slows the ship', afterFurl < Math.max(0.5, beforeFurl * 0.5), `${beforeFurl.toFixed(2)} -> ${afterFurl.toFixed(2)} m/s after 15 s`);

    // Fault: the same intent sequence again, as after a lost response.
    phase = 'fault: duplicate seq';
    const revBefore = a.plan.rev;
    const duplicate = await a.intent({ headingDeg: norm(windFrom + 120), sails: SAILS.full }, a.seq);
    check('duplicate seq answers stale', duplicate.ok && duplicate.body.outcome === 'stale', `${duplicate.status} ${duplicate.code ?? duplicate.body?.outcome}`);
    check('duplicate seq keeps the stored plan', duplicate.body?.plan?.rev === revBefore, `rev ${revBefore} -> ${duplicate.body?.plan?.rev}`);
    await steer('under way again', { headingDeg: norm(windFrom + 120), sails: SAILS.full }, 6);

    // Fault: a second tab (new cookie jar) joins for A.
    phase = 'fault: second join';
    await pollA.stop();
    const first = a;
    const second = new Captain({ label: 'c01b', email: a.email, name: a.name, ...captainOptions });
    await signIn(second, { create: false });
    const secondJoin = await second.join(options.scene, options.hull);
    check('second session joins with a newer epoch', secondJoin.ok && second.epoch > first.epoch, `${first.epoch} -> ${second.epoch}`);
    if (!secondJoin.ok) throw new Error(`second join failed: ${secondJoin.status} ${secondJoin.code}`);
    const takeover = poseGap(evaluatePlan(first.plan, second.plan.t0), second.plan.start);
    check('takeover starts where the old plan was', takeover.m < FROZEN_POSE_TOLERANCE_M, `${takeover.m.toFixed(4)} m`);
    notes.push(`second join intent carried over: ${JSON.stringify(second.plan.intent ?? null)}`);
    const oldSync = await first.sync();
    check('old epoch sync answers 409 superseded', oldSync.status === 409 && oldSync.code === 'superseded', `${oldSync.status} ${oldSync.code}`);
    const oldIntent = await first.intent({ headingDeg: 0, sails: SAILS.full });
    check('old epoch intent answers 409 superseded', oldIntent.status === 409 && oldIntent.code === 'superseded', `${oldIntent.status} ${oldIntent.code}`);
    a = second;
    sessionsOfA.push(a);
    pollA = startPolling(a, { onSync: noteEnd });
    await sleep(2 * tuning.pollMs + 1000);
    check('B follows A into the new epoch', watch.plan.epoch === a.epoch, `B has epoch ${watch.plan.epoch}, A ${a.epoch}`);

    // Fault: A stops polling until its lease has run out.
    await steer('under way before silence', { headingDeg: norm(windFrom + 120), sails: SAILS.full }, 4);
    phase = 'fault: lease expiry';
    await pollA.stop();
    const frozenPlan = a.plan;
    const leaseUntil = a.leaseUntilMs;
    const silentFrom = sightings.length;
    await sleep(Math.max(0, leaseUntil - a.serverNow()) + 5000 + tuning.pollMs);
    const during = sightings.slice(silentFrom);
    const live = during.filter((s) => s.serverTimeMs < leaseUntil);
    check('B sees A live until the lease expires', live.length > 0 && live.every((s) => isLiveCaptain(s.entry)), `${live.length} polls`);
    const frozenAt = Math.min(frozenPlan.endMs, leaseUntil);
    checkAway('lease expiry', during.filter((s) => s.serverTimeMs >= leaseUntil), frozenPlan, frozenAt);
    const expired = await a.sync();
    check('sync after the lease answers 409 lease_expired', expired.status === 409 && expired.code === 'lease_expired', `${expired.status} ${expired.code}`);
    const rejoin = await a.join(options.scene, options.hull);
    if (!rejoin.ok) throw new Error(`re-join failed: ${rejoin.status} ${rejoin.code}`);
    const frozenGap = poseGap(evaluatePlan(frozenPlan, frozenAt), rejoin.body.plan.start);
    check('re-join resumes at the frozen pose', frozenGap.m < FROZEN_POSE_TOLERANCE_M, `${frozenGap.m.toFixed(4)} m, ${frozenGap.deg.toFixed(4)} deg (plan end ${frozenPlan.endMs - leaseUntil} ms vs lease)`);
    check('re-join has a newer epoch', rejoin.body.epoch > frozenPlan.epoch, `${frozenPlan.epoch} -> ${rejoin.body.epoch}`);
    notes.push(`re-join plan: start v ${rejoin.body.plan.start.v}, intent ${JSON.stringify(rejoin.body.plan.intent ?? null)}, end ${rejoin.body.plan.end}`);
    pollA = startPolling(a, { onSync: noteEnd });
    phase = 'after re-join';
    await sleep(2 * tuning.pollMs + 1000);
    check('B sees A live again after re-join', isLiveCaptain(sightings.at(-1)?.entry) && watch.plan.epoch === a.epoch, `epoch ${watch.plan.epoch}`);

    // Leave.
    phase = 'leave';
    await pollA.stop();
    const leave = await a.leave();
    check('leave succeeds', leave.ok, `${leave.status} ${leave.code ?? ''}`);
    await sleep(2 * tuning.pollMs + 1000);
    // Exclude polls already in flight when the leave committed.
    if (leave.ok) checkAway('leave', sightings.filter((s) => s.sentAt >= leave.receivedAt), a.plan, leave.body.serverTimeMs);
    const afterLeave = await a.sync();
    check('sync after leave answers 409 lease_expired', afterLeave.status === 409 && afterLeave.code === 'lease_expired', `${afterLeave.status} ${afterLeave.code}`);
  } catch (error) {
    check('scenario ran to the end', false, error.message);
  } finally {
    clearInterval(sampler);
    await Promise.all([pollA.stop(), pollB.stop()]);
    await b.leave();
  }

  const ownSwitches = sessionsOfA.flatMap((s) => s.own.switches);
  const sameEpoch = ownSwitches.filter((s) => s.from.epoch === s.to.epoch);
  const ordering = [...sessionsOfA.flatMap((s) => s.own.violations), ...b.own.violations, ...watch.violations];
  const continuity = Math.max(0, ...sameEpoch.map((s) => s.atT0.m));
  check('no plan revision ordering violations', ordering.length === 0, JSON.stringify(ordering.slice(0, 3)));
  check('every plan is well formed', sessionsOfA.every((s) => s.planProblems.length === 0) && b.planProblems.length === 0 && remoteProblems.length === 0, JSON.stringify([...sessionsOfA.flatMap((s) => s.planProblems), ...remoteProblems].slice(0, 3)));
  check('each new plan starts on the old one (same epoch)', continuity < FROZEN_POSE_TOLERANCE_M, `max ${continuity.toFixed(4)} m over ${sameEpoch.length} plans`);
  check('roster hides private fields', rosterLeaks.length === 0, [...new Set(rosterLeaks)].join(','));

  const remoteSwitches = watch.switches.map((s) => ({ phase: s.phase, from: s.from, to: s.to, ageMs: Math.round(s.ageMs), metres: s.atReceipt.m, headingDeg: s.atReceipt.deg }));
  return {
    checks,
    notes,
    created,
    clock: { a: { offsetMs: a.clock.offsetMs, rttMs: a.clock.rttMs }, b: { offsetMs: b.clock.offsetMs, rttMs: b.clock.rttMs } },
    divergence: { note: 'B evaluates A\'s roster plan at B\'s server time; A evaluates its confirmed plan at A\'s server time, same instant.', atPoll: gapSummary(atPoll), sampled200ms: gapSummary(sampled) },
    remotePlanSwitches: { note: 'Old and new plan at the time B received the new one: the correction a viewer blends.', ...gapSummary(remoteSwitches.map((s) => ({ m: s.metres, deg: s.headingDeg }))), planAgeMs: summarize(remoteSwitches.map((s) => s.ageMs), 0), list: remoteSwitches },
    ownPlanContinuityM: continuity,
    orderingViolations: ordering,
    intentAcceptedLatencyMs: summarize(acceptedLatencyMs, 1),
    remoteInputDelayMs: summarize(remoteInputDelayMs, 0),
    planEnds,
  };
}

async function runLoad(options, metrics) {
  const random = seededRandom(options.seed);
  const captainOptions = { password: options.password, baseUrl: options.base, metrics, delayMs: delayFor(options, random) };
  const { captains, created } = await signInCaptains(options.captains, { ...options, composeProject: options['compose-project'], captain: captainOptions });
  const startedAt = wallNow();
  const joins = await Promise.all(captains.map((c) => c.join(options.scene, options.hull)));
  // A join that failed on the server or the network is tried once more, one at a time, as a client backing off would.
  for (const [i, join] of joins.entries()) {
    if (join.status !== 0 && join.status < 500) continue;
    metrics.bump('joinRetries');
    joins[i] = await captains[i].join(options.scene, options.hull);
  }
  const active = captains.filter((_, i) => joins[i].ok);
  const rosterSizes = [];
  const remote = new Map(); // `${viewer} ${actorId}` -> PlanStream
  const first429AtSec = { value: null };
  let running = true;

  const loops = active.flatMap((captain, index) => {
    const own = seededRandom(options.seed * 1000 + index + 1);
    const on429 = async (response) => {
      first429AtSec.value ??= (wallNow() - startedAt) / 1000;
      await sleep((response.retryAfterSec ?? 2) * 1000);
    };
    const polling = startPolling(captain, {
      random: own,
      jitter: 0.2,
      onSync: (response) => {
        rosterSizes.push(captain.roster.length);
        for (const entry of captain.roster) {
          const id = `${captain.label} ${entry.actorId}`;
          if (!remote.has(id)) remote.set(id, new PlanStream());
          remote.get(id).accept(entry.plan, response.body.serverTimeMs);
        }
      },
      onError: async (response) => {
        if (response.status === 429) await on429(response);
        else if (response.status === 409 && ['lease_expired', 'not_joined'].includes(response.code)) {
          metrics.bump('rejoins');
          if (!(await captain.join(options.scene, options.hull)).ok) return 'stop';
        } else if (response.status === 401 || response.code === 'superseded') return 'stop';
        else await sleep(2000);
        return 'continue';
      },
    });
    const steering = (async () => {
      while (running) {
        const waitMs = 5000 + own() * 10000;
        for (let waited = 0; waited < waitMs && running; waited += 250) await sleep(250);
        if (!running) break;
        const response = await captain.intent({ headingDeg: Math.floor(own() * 360), sails: own() < 0.85 ? SAILS.full : SAILS.furled, rowing: false });
        if (response.status === 429) await on429(response);
      }
    })();
    return [{ stop: () => polling.stop() }, { stop: () => steering }];
  });

  await sleep(options.seconds * 1000);
  running = false;
  await Promise.all(loops.map((loop) => loop.stop()));
  const elapsedSec = (wallNow() - startedAt) / 1000;
  await Promise.all(active.map((c) => c.leave()));

  const counters = metrics.report().counters;
  const ordering = [...active.flatMap((c) => c.own.violations), ...[...remote.values()].flatMap((s) => s.violations)];
  const errors = metrics.report().errors;
  return {
    created,
    captains: { asked: options.captains, joined: active.length },
    elapsedSec: Number(elapsedSec.toFixed(1)),
    requestsPerSec: Number((metrics.requests / elapsedSec).toFixed(2)),
    writesPerSec: {
      note: 'A response whose own plan rev changed counts as a plan write; a changed leaseUntilMs with the same rev counts as a lease write.',
      plan: Number(((counters.planWrites ?? 0) / elapsedSec).toFixed(3)),
      lease: Number(((counters.leaseWrites ?? 0) / elapsedSec).toFixed(3)),
      perCaptainPerMin: Number(((((counters.planWrites ?? 0) + (counters.leaseWrites ?? 0)) / elapsedSec / Math.max(1, active.length)) * 60).toFixed(2)),
    },
    rosterSize: summarize(rosterSizes, 1),
    rateLimited: { count: Object.entries(errors).filter(([k]) => k.includes(' 429 ')).reduce((s, [, n]) => s + n, 0), firstAtSec: first429AtSec.value },
    orderingViolations: ordering,
    planProblems: active.flatMap((c) => c.planProblems).slice(0, 20),
    joinFailures: joins.filter((j) => !j.ok).map((j) => `${j.status} ${j.code}`),
  };
}

const fmt = (s, unit) => (s.n === 0 ? 'no samples' : `p50 ${s.p50} / p95 ${s.p95} / max ${s.max} ${unit} (n=${s.n})`);

function printSummary(report) {
  const { options, result, requests } = report;
  const lines = [`movement sync trial: ${options.scenario} against ${options.base} (${report.environment})`];
  if (options['latency-ms'] || options['jitter-ms']) lines.push(`injected one-way latency ${options['latency-ms']} ms ± ${options['jitter-ms']} ms`);
  if (options.scenario === 'two' && result.divergence) {
    lines.push(`remote vs confirmed, at B's polls:   ${fmt(result.divergence.atPoll.metres, 'm')}`);
    lines.push(`remote vs confirmed, every 200 ms:   ${fmt(result.divergence.sampled200ms.metres, 'm')}; heading ${fmt(result.divergence.sampled200ms.headingDeg, 'deg')}`);
    lines.push(`correction at a remote plan switch:  ${fmt(result.remotePlanSwitches.metres, 'm')}; heading ${fmt(result.remotePlanSwitches.headingDeg, 'deg')}`);
    lines.push(`plan age when B first sees it:       ${fmt(result.remotePlanSwitches.planAgeMs, 'ms')}`);
    lines.push(`intent -> accepted:                  ${fmt(result.intentAcceptedLatencyMs, 'ms')}`);
    lines.push(`intent sent -> visible to B:         ${fmt(result.remoteInputDelayMs, 'ms')}`);
    lines.push(`ordering violations ${result.orderingViolations.length}; own plan continuity max ${result.ownPlanContinuityM.toFixed(4)} m; plan ends ${JSON.stringify(result.planEnds)}`);
  }
  if (options.scenario === 'load') {
    lines.push(`${result.captains.joined}/${result.captains.asked} captains for ${result.elapsedSec} s; ${result.requestsPerSec} requests/s`);
    lines.push(`writes/s: plan ${result.writesPerSec.plan}, lease ${result.writesPerSec.lease} (${result.writesPerSec.perCaptainPerMin} per captain per minute)`);
    const renewals = Object.entries(requests.counters).filter(([k]) => k.startsWith('renewals')).map(([k, n]) => `${k.replace('renewals after ', '')} ×${n}`);
    lines.push(`poll renewals by the replaced plan's end: ${renewals.join(', ') || 'none'}; join retries ${requests.counters.joinRetries ?? 0}; re-joins ${requests.counters.rejoins ?? 0}`);
    lines.push(`roster size: min ${result.rosterSize.min} / p50 ${result.rosterSize.p50} / max ${result.rosterSize.max}; rate limited ${result.rateLimited.count}${result.rateLimited.firstAtSec === null ? '' : ` (first at ${result.rateLimited.firstAtSec.toFixed(1)} s)`}; ordering violations ${result.orderingViolations.length}`);
  }
  lines.push('request latency:');
  for (const [endpoint, s] of Object.entries(requests.latencyMs)) lines.push(`  ${endpoint.padEnd(7)} ${fmt(s, 'ms')}`);
  const errors = Object.entries(requests.errors);
  lines.push(errors.length === 0 ? 'errors: none' : `errors: ${errors.map(([k, n]) => `${k} ×${n}`).join('; ')}`);
  for (const c of result.checks ?? []) lines.push(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? `  [${c.detail}]` : ''}`);
  for (const note of result.notes ?? []) lines.push(`  note: ${note}`);
  if (result.aborted) lines.push(`ABORTED: ${result.aborted} ${JSON.stringify(result.lastBodies)}`);
  console.log(lines.join('\n'));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const metrics = new Metrics();
  const startedAt = new Date();
  const result = options.scenario === 'two' ? await runTwo(options, metrics) : await runLoad(options, metrics);
  const { password: _password, ...shownOptions } = options;
  const report = { tool: 'tools/sync/trial.mjs', startedAt: startedAt.toISOString(), environment: process.env.TRIAL_ENVIRONMENT ?? 'local, not hosting capacity', options: shownOptions, tuning: { pollMs: tuning.pollMs, leaseMs: tuning.leaseMs }, result, requests: metrics.report() };
  printSummary(report);
  mkdirSync(REPORT_DIR, { recursive: true });
  const file = `${REPORT_DIR}${options.scenario}-${startedAt.toISOString().replace(/[:.]/g, '-')}.json`;
  writeFileSync(file, `${JSON.stringify(report, null, 1)}\n`);
  console.log(`report: ${file}`);
  const failed = (result.checks ?? []).some((c) => !c.pass) || Boolean(result.aborted);
  process.exitCode = failed ? 1 : 0;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
