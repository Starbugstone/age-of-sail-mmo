/**
 * Abstract model of the movement-sync protocol (docs/movement-sync.md, API and SyncClient
 * sections): one captain's server row, up to two tabs of that captain, one observer captain and
 * a network that delays, reorders, duplicates and loses requests and answers.
 *
 * Abstractions. Time is integer ticks and every clock is stored relative to now (`lease` ticks
 * left, plan `el` ticks elapsed of `len`), so the state space is finite without a time horizon.
 * A pose is the elapsed time along a plan. Clients are untimed: a tab may send, give up on an
 * answer or stay silent at any step, which covers sleep, backoff and poll cadence (the timed
 * lease arithmetic is in lease-model.mjs). A request a tab gave up on stays in the network and
 * can still reach the server, as an aborted fetch does. Weather steps are in lease-model.mjs.
 * Runs are cut at `maxEpoch` joins and `maxRev` plans.
 */

export const SPEC = Object.freeze({
  /** 10 s ticks: movement.json has leaseMs 50 s, segmentMaxMs 30 s, renewWithinMs 12 s, leaseHeartbeatMs 20 s. */
  LEASE: 5,
  SEG: 3,
  RENEW: 1,
  HB: 2,
  tabs: 2,
  steers: 1,
  leaves: 0,
  dups: 0,
  maxNet: 2,
  maxEpoch: 4,
  maxRev: 6,
  observer: false,
  /** Doc and MovementService::claim: `superseded` before `lease_expired`. 'leaseFirst' is the counterexample. */
  checkOrder: 'epochFirst',
  /** Doc and PHP: `lease_expired` before `stale`. true is the counterexample. */
  staleBeforeLease: false,
  /**
   * How join treats `joinId` and `resumeEpoch`.
   * true: MovementService::join. The same joinId replays the stored row, dead lease or not,
   *   unless the lease is dead and resumeEpoch names the stored epoch; then a new epoch.
   * 'newEpochWhenLeaseDead': the rule the server had first, kept as a counterexample. The same
   *   joinId replays the row only while its lease is live.
   * false: a client that sends no joinId, which the server still accepts.
   */
  joinFix: true,
  /** SyncClient: a join answer whose lease is already dead is followed at once by a re-join with resumeEpoch. */
  rejoinOnDeadJoin: true,
  /** How often the player may press join again in a tab that already joined, left or was superseded. */
  rejoins: 0,
  mutation: null,
});

const ORDERS = ['A', 'B'];

export function initialState(cfg) {
  return {
    row: null,
    /** Ghost: `endedBy[e]` is the tab whose join ended epoch e. */
    endedBy: [],
    steals: 0,
    tabs: Array.from({ length: cfg.tabs }, () => ({
      st: 'idle', epoch: null, nextSeq: 1, needJoin: false, auto: false,
      pending: null, retry: null, last: null, plan: null, req: null,
    })),
    net: [],
    obs: null,
    left: { steers: cfg.steers, leaves: cfg.leaves, dups: cfg.dups, rejoins: cfg.rejoins },
  };
}

const newer = (a, b) => b === null || a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
const reached = (plan) => Math.min(plan.el, plan.len);
const remaining = (plan) => plan.len - reached(plan);

function passTime(s, cfg) {
  const { row } = s;
  if (row !== null) {
    row.lease = Math.max(0, row.lease - 1);
    row.since = Math.min(cfg.HB, row.since + 1);
    row.plan.el = Math.min(row.plan.len + 1, row.plan.el + 1);
  }
  if (s.obs !== null) s.obs.rem = Math.max(0, s.obs.rem - 1);
}

function issue(row, cfg, violations) {
  row.rev += 1;
  row.plan = { len: cfg.mutation === 'planIgnoresLease' ? cfg.SEG : Math.min(cfg.SEG, row.lease), el: 0 };
  if (row.plan.len > row.lease) violations.push('PlanWithinLease');
}

function renewLease(row, cfg) {
  row.lease = cfg.LEASE;
  row.since = 0;
}

const joined = (row) => ({ ok: 'joined', epoch: row.epoch, p: [row.epoch, row.rev], dead: row.lease === 0 });

/** The server handles one request under the captain's row lock. Returns the answer, or null past the bounds. */
function serve(s, m, cfg, violations) {
  const row = s.row;

  if (m.k === 'join') {
    if (row !== null && cfg.joinFix) {
      if (m.jid === row.jid) {
        const replay =
          cfg.joinFix === 'newEpochWhenLeaseDead' ? row.lease > 0 : !(row.lease === 0 && m.resume === row.epoch);
        if (replay) return joined(row);
      } else if (m.resume !== null) {
        return { err: 'superseded', self: false };
      }
    }
    if (row !== null && (row.epoch >= cfg.maxEpoch || row.rev >= cfg.maxRev)) return null;
    let intent = 'furled';
    if (row !== null) {
      const startsAt = cfg.mutation === 'joinEvaluatesAtNow' ? row.plan.el : reached(row.plan);
      if (startsAt !== reached(row.plan)) violations.push('ContinuityAndFrozenResume');
      if (row.lease > 0) intent = row.intent;
      s.endedBy[row.epoch] = m.tab;
      if (!m.w && row.joinTab !== m.tab) violations.push('AbandonedJoinNeverTakesOver');
      if (m.auto && row.joinTab !== m.tab) {
        violations.push('AutoRejoinNeverSteals');
        s.steals = Math.min(2, s.steals + 1);
        if (s.steals >= 2) violations.push('NoEpochPingPong');
      }
    }
    s.row = {
      epoch: (row?.epoch ?? 0) + 1, rev: row?.rev ?? 0, seq: 0, intent, plan: null,
      lease: cfg.LEASE, since: 0, jid: m.jid, joinTab: m.tab, accepted: [],
    };
    issue(s.row, cfg, violations);
    return joined(s.row);
  }

  if (row === null) return { err: 'not_joined' };
  const superseded = m.epoch < row.epoch ? { err: 'superseded', self: s.endedBy[m.epoch] === m.tab } : null;
  if (m.k === 'leave') {
    if (superseded) return superseded;
    // PHP writes the stopped plan with rev + 1 even when the lease has already ended.
    row.plan = { len: reached(row.plan), el: reached(row.plan) };
    row.rev += 1;
    row.lease = 0;
    return { ok: 'left' };
  }
  const staleSeq = m.k === 'intent' && m.seq <= row.seq;
  const expired = row.lease === 0 && !(cfg.staleBeforeLease && staleSeq) ? { err: 'lease_expired' } : null;
  const refusal = cfg.checkOrder === 'epochFirst' ? (superseded ?? expired) : (expired ?? superseded);
  if (refusal) {
    if (refusal === expired && superseded) violations.push('SupersededTabNeverToldToRejoin');
    return refusal;
  }
  if (row.rev >= cfg.maxRev) return null;

  if (m.k === 'intent') {
    const duplicate = cfg.mutation === 'seqStrictlyLess' ? m.seq < row.seq : staleSeq;
    if (duplicate) {
      if (row.lease === 0) violations.push('StaleAnswerOnlyWhileLeaseLive');
      return { ok: 'stale', p: [row.epoch, row.rev], seq: row.seq };
    }
    if (row.joinTab !== m.tab) violations.push('OneTabPerEpoch');
    if (row.accepted.includes(m.seq)) violations.push('RetryNeverAcceptedTwice');
    row.accepted.push(m.seq);
    row.seq = m.seq;
    row.intent = m.o;
    renewLease(row, cfg);
    issue(row, cfg, violations);
    return { ok: 'accepted', p: [row.epoch, row.rev], seq: row.seq };
  }

  // A reissue that would not end later than the stored plan is dropped, and only then (or when
  // the plan is not due) does the heartbeat apply. Plans stopped at the coast are not modelled.
  const due = remaining(row.plan) <= cfg.RENEW;
  if (due && Math.min(cfg.SEG, cfg.LEASE) > remaining(row.plan)) {
    renewLease(row, cfg);
    issue(row, cfg, violations);
  } else if (row.since >= cfg.HB) {
    renewLease(row, cfg);
  }
  return { ok: 'synced', p: [row.epoch, row.rev] };
}

/** SyncClient.pump: join first, then a retried intent, then a new intent, then a poll. */
function pump(t, index, cfg) {
  if (t.needJoin || t.epoch === null) {
    const m = { k: 'join', tab: index, auto: t.auto, jid: 0, resume: null, w: true };
    if (cfg.joinFix) {
      m.jid = index + 1;
      m.resume = t.auto ? t.epoch : null;
    }
    return m;
  }
  if (t.retry !== null && t.pending !== null) t.retry = null;
  let intent = t.retry;
  if (intent === null && t.pending !== null) {
    intent = { seq: t.nextSeq, o: t.pending };
    t.nextSeq += 1;
    t.pending = null;
  }
  if (intent === null) return { k: 'sync', tab: index, epoch: t.epoch, w: true };
  t.last = intent.o;
  return { k: 'intent', tab: index, epoch: t.epoch, seq: intent.seq, o: intent.o, w: true };
}

/** SyncClient.handle for an answer that arrived. The states joining, live and reconnecting are one `active`. */
function receive(t, resp, violations, cfg) {
  const { req } = t;
  t.req = null;
  if (resp.ok === 'joined') {
    t.needJoin = false;
    t.auto = false;
    // A join the server replays keeps the epoch, and with it the intent sequence.
    if (resp.epoch !== t.epoch) t.nextSeq = 1;
    t.epoch = resp.epoch;
    t.pending ??= t.retry?.o ?? null;
    t.retry = null;
    if (t.plan !== null && newer(t.plan, resp.p)) violations.push('OwnPlansNeverRollBack');
    t.plan = resp.p;
    if (resp.dead && cfg.rejoinOnDeadJoin) {
      t.needJoin = true;
      t.auto = true;
    }
  } else if (resp.ok) {
    if (newer(resp.p, t.plan)) t.plan = resp.p;
    if (req.k === 'intent') {
      t.retry = null;
      if (resp.ok === 'stale' && resp.seq > req.seq) {
        t.nextSeq = Math.max(t.nextSeq, resp.seq + 1);
        t.pending ??= req.o;
      }
    }
  } else if (resp.err === 'superseded') {
    if (resp.self) violations.push('NeverSupersededByItself');
    t.st = 'superseded';
    t.pending = null;
    t.retry = null;
    t.needJoin = false;
  } else {
    t.pending ??= (req.k === 'intent' ? req.o : null) ?? t.last;
    t.retry = null;
    t.last = null;
    t.needJoin = true;
    t.auto = true;
  }
}

const describe = (m) =>
  m.k === 'join'
    ? `join${m.auto ? ' (automatic re-join)' : ''}${m.resume != null ? ` resumeEpoch=${m.resume}` : ''}`
    : m.k === 'intent'
      ? `intent epoch=${m.epoch} seq=${m.seq} order=${m.o}`
      : `${m.k} epoch=${m.epoch}`;

const describeAnswer = (r) =>
  r.err ?? (r.ok === 'joined' ? `joined epoch=${r.epoch} rev=${r.p[1]}${r.dead ? ' with a dead lease' : ''}` : r.p ? `${r.ok} plan=(${r.p})` : r.ok);

function sortNet(net) {
  if (net.length < 2) return;
  const keyed = net.map((m) => [JSON.stringify(m), m]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  keyed.forEach(([, m], at) => void (net[at] = m));
}

const copy = (s) => ({
  row: s.row && { ...s.row, plan: { ...s.row.plan }, accepted: [...s.row.accepted] },
  endedBy: [...s.endedBy],
  steals: s.steals,
  tabs: s.tabs.map((t) => ({ ...t, plan: t.plan && [...t.plan], retry: t.retry && { ...t.retry }, req: t.req && { ...t.req } })),
  net: s.net.map((m) => ({ ...m })),
  obs: s.obs && { p: [...s.obs.p], rem: s.obs.rem },
  left: { ...s.left },
});

function stateViolations(s) {
  return s.obs !== null && s.row !== null && s.obs.rem > 0 && s.row.lease === 0
    ? ['ObserverNeverSeesMotionPastLease']
    : [];
}

export function nextSteps(cfg) {
  return (state) => {
    const steps = [];
    const step = (label, mutate) => {
      const s = copy(state);
      const violations = [];
      if (mutate(s, violations) === false) return;
      sortNet(s.net);
      steps.push({ label, state: s, violations: [...violations, ...stateViolations(s)] });
    };

    step('time passes: 1 tick', (s) => passTime(s, cfg));

    state.tabs.forEach((tab, i) => {
      const name = `tab ${i + 1}`;
      if (tab.st === 'idle' && (i === 0 || state.tabs[i - 1].st !== 'idle')) {
        step(`${name}: player opens the game (join queued)`, (s) => {
          Object.assign(s.tabs[i], { st: 'active', needJoin: true });
        });
      }
      if (state.left.rejoins > 0 && tab.st !== 'idle' && tab.epoch !== null) {
        // SyncClient.join: a new generation, so the answer to anything in flight is discarded.
        step(`${name}: player presses join again`, (s) => {
          for (const m of s.net) if (m.tab === i) m.w = false;
          Object.assign(s.tabs[i], { st: 'active', needJoin: true, auto: false, pending: null, retry: null, last: null, req: null });
          s.left.rejoins -= 1;
        });
      }
      if (tab.st !== 'active') return;
      if (state.left.steers > 0 && tab.epoch !== null) {
        for (const order of ORDERS.slice(0, Math.max(cfg.steers, 1))) {
          if ((tab.pending ?? tab.retry?.o ?? tab.last) === order) continue;
          step(`${name}: helm orders ${order}`, (s) => {
            s.tabs[i].pending = order;
            s.left.steers -= 1;
          });
        }
      }
      if (tab.req === null && state.net.length < cfg.maxNet) {
        step('', (s) => {
          const m = pump(s.tabs[i], i, cfg);
          s.tabs[i].req = m;
          s.net.push({ ...m });
        });
        steps.at(-1).label = `${name}: sends ${describe(steps.at(-1).state.tabs[i].req)}`;
        if (state.left.leaves > 0 && tab.epoch !== null) {
          step(`${name}: player leaves (leave epoch=${tab.epoch} sent, tab stopped)`, (s) => {
            const t = s.tabs[i];
            s.net.push({ k: 'leave', tab: i, epoch: t.epoch, w: false });
            Object.assign(t, { st: 'stopped', pending: null, retry: null, needJoin: false });
            s.left.leaves -= 1;
          });
        }
      }
      if (tab.req !== null) {
        step(`${name}: gives up waiting for ${describe(tab.req)} (timeout; the request may still arrive)`, (s) => {
          const t = s.tabs[i];
          const awaited = s.net.find((m) => m.w && m.tab === i);
          if (awaited) awaited.w = false;
          if (t.req.k === 'intent') t.retry = { seq: t.req.seq, o: t.req.o };
          t.req = null;
        });
      }
    });

    state.net.forEach((m, at) => {
      for (const duplicate of state.left.dups > 0 && m.k !== 'leave' ? [false, true] : [false]) {
        let answer = null;
        step('', (s, violations) => {
          const [taken] = s.net.splice(at, 1);
          if (duplicate) {
            s.net.push({ ...taken, w: false });
            s.left.dups -= 1;
          }
          answer = serve(s, taken, cfg, violations);
          if (answer === null) return false;
          if (taken.w) receive(s.tabs[taken.tab], answer, violations, cfg);
          return true;
        });
        if (answer === null) continue;
        const fate = m.w ? ', which the tab receives' : ' (nobody is waiting for the answer)';
        const copy = duplicate ? ' (a duplicate stays in the network)' : '';
        steps.at(-1).label = `server: tab ${m.tab + 1} ${describe(m)} -> ${describeAnswer(answer)}${fate}${copy}`;
      }
    });

    if (cfg.observer) {
      step('observer: syncs and applies the roster', (s, violations) => {
        const live = s.row !== null && s.row.lease > 0;
        const seen = live ? { p: [s.row.epoch, s.row.rev], rem: remaining(s.row.plan) } : null;
        if (seen !== null && s.obs !== null && newer(s.obs.p, seen.p)) violations.push('RemotePlansNeverRollBack');
        s.obs = seen;
      });
    }
    return steps;
  };
}
