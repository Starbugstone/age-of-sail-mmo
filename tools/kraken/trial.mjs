// One isolated HTTP cookie jar per captain. Deliberately no host argument or remote mode.
import { appendFileSync } from 'node:fs';
import catalogue from '../../shared/data/economy/goods.json' with { type: 'json' };
import { ApiClient, sleep, wallNow } from '../sync/http.mjs';
import { evaluatePlan, headingGapDeg, radToDeg } from '../sync/plan.mjs';
import { Metrics, summarize } from '../sync/stats.mjs';

const [, , run, count, formation] = process.argv;
const size = Number(count);
if (!/^[a-f0-9]{10}$/.test(run) || ![2, 4, 8, 12].includes(size) || !['sailing', 'line'].includes(formation)) {
  throw new Error('Use tools/kraken/local.sh [line|sailing|both] [4|8|12]');
}
const metrics = new Metrics();
const warnings = [];
const seen = new Set();
const missed = [];
const cadence = [];
const impacts = new Set();
const failures = new Set(['order_unavailable', 'encounter_closed', 'encounter_stale']);
const firstVolley = new Set();
const intervalMs = 1000;
const pairCost = ['shot', 'powder'].reduce((sum, id) => sum + catalogue.goods.find(g => g.id === id).baseMinor, 0);

async function post(captain, path, body) {
  const result = await captain.api.post('/api/v1/' + (path === 'login' ? 'auth/' : 'movement/') + path, body);
  metrics.record(path, result.ms, result.status, result.code);
  if (!result.ok && !(path === 'kraken' && failures.has(result.code))) {
    throw new Error('Captain ' + captain.i + ', ' + path + ' ' + result.status + ' ' + result.code);
  }
  return result;
}

const fleet = await Promise.all(Array.from({ length: size }, async (_, i) => {
  const tag = 'brig-' + run + '-' + i;
  const captain = { i, api: new ApiClient({ baseUrl: 'http://127.0.0.1:18694' }), opened: 0, seq: 0 };
  await post(captain, 'login', { email: tag + '@example.com', password: 'harbour-' + tag + '-pass' });
  const joined = await post(captain, 'join', { sceneId: 'sea:mediterranean', hullId: 'hero-merchant' });
  captain.epoch = joined.body.epoch;
  return captain;
}));

async function poll(captain) {
  if (captain.result) return;
  const { epoch, i } = captain;
  const { ms, body, sentAt } = await post(captain, 'sync', { epoch });
  if (captain.sentAt) cadence.push(sentAt - captain.sentAt);
  captain.sentAt = sentAt;
  const b = body.kraken?.battle;
  if (!b) throw new Error('No battle for captain ' + i);
  captain.announcement ??= body.kraken.window;
  const now = body.serverTimeMs;
  const { pass: p, wave, id, revision } = b;
  const key = i + '.' + wave;
  const previous = captain.previous;
  if (previous && wave > previous.wave && previous.status === 'fighting') {
    // Even a completely skipped pass must appear in the report. An ally may
    // break a grip before the first warning poll, cancelling that attack.
    const previousKey = i + '.' + previous.wave;
    if (!previous.protected && !previous.pass.brokenMs && !seen.has(previousKey)) missed.push(previousKey);
    for (let lost = previous.wave + 1; lost < wave; lost++) missed.push(i + '.' + lost);
  }
  captain.previous = b;
  if (!seen.has(key) && now >= p.warnMs && !p.brokenMs && !b.protected && (!b.result || b.resolvedMs > p.impactMs)) {
    seen.add(key);
    // Deduct a full round trip, even though serverTimeMs falls between send and receipt.
    warnings.push(p.impactMs - now - ms);
  }
  if (p.resolved) impacts.add(wave);
  if (b.result) {
    captain.result = b;
    return;
  }
  if (b.status !== 'fighting') return;
  if (body.nextPollMs !== intervalMs) throw new Error('Expected the encounter cadence');
  const pose = evaluatePlan(body.plan, now);
  const threatened = Math.hypot(pose.x - p.targetX, pose.z - p.targetZ) <= p.radiusM;
  const order = b.canBrace && threatened && p.impactMs - now < 4000 ? 'brace'
    : b.canFire ? 'fire' : b.canRepair && b.hull <= 76 && p.resolved ? 'repair' : null;
  if (order) {
    const accepted = await post(captain, 'kraken', { epoch, id, revision, commandId: run + '-order-' + revision, order });
    if (accepted.ok) {
      metrics.bump(order);
      captain.opened += accepted.body.opened;
      if (wave === 1 && order === 'fire') firstVolley.add(i);
    } else {
      metrics.bump('refused-' + order);
    }
  }
  // The line starts with guns bearing. The dispersed fleet sails in and rows to
  // manoeuvre for each new target, then heaves to. Both use the normal helm endpoint.
  const approach = formation === 'sailing' && now < b.startMs + 5000;
  const rowing = formation === 'sailing' && now >= b.startMs + 5000 && now < p.startsMs + 8000;
  const bearing = Math.atan2(p.x - pose.x, p.z - pose.z);
  const heading = approach ? pose.h : bearing + (b.side === 'port' ? Math.PI / 2 : -Math.PI / 2);
  const sails = approach ? 'full' : 'furled';
  const intent = body.plan.intent;
  if (rowing !== intent.rowing || sails !== intent.sails || headingGapDeg(heading, intent.headingDeg * Math.PI / 180) > 4) {
    await post(captain, 'intent', { epoch, seq: ++captain.seq, headingDeg: radToDeg(heading), rowing, sails });
  }
}

const start = wallNow();
// Give the lead ship the opening breach, then poll all ships together every second.
await poll(fleet[0]);
await Promise.all(fleet.slice(1).map(poll));
// Each ship waits only for its own orders. Record late cycles rather than stalling
// the entire fleet behind one slow response or discarding a slow measurement.
await Promise.all(fleet.map(async captain => {
  let due = start + intervalMs;
  while (!captain.result) {
    if (due - start > 750000) throw new Error('Encounter did not settle');
    await sleep(due - wallNow());
    await poll(captain);
    due = Math.max(due + intervalMs, captain.sentAt + intervalMs - 1);
    if (wallNow() > due) metrics.bump('lateCycle');
  }
}));

const b = fleet[0].result;
if (fleet.some(c => c.result.id !== b.id || c.result.resolvedMs !== b.resolvedMs || c.result.shareMinor !== b.shareMinor)) {
  throw new Error('Inconsistent settlement');
}
const summary = {
  size, formation, outcome: b.result, durationSec: (b.resolvedMs - b.startMs) / 1000,
  waves: b.wave, impacts: impacts.size, firstVolley: firstVolley.size, warningLeftMs: summarize(warnings, 1),
  missed,
  hits: fleet.map(c => c.result.hits), fired: fleet.map(c => c.result.fired), pairs: fleet.map(c => c.opened),
  share: b.shareMinor / 100, netAtBase: summarize(fleet.map(c => (b.shareMinor - c.opened * pairCost) / 100), 2),
  cadenceMs: summarize(cadence, 1), ...metrics.report(),
};
console.log(JSON.stringify(summary));
appendFileSync('frontend/lab-captures/kraken-online/trials.jsonl', JSON.stringify(summary) + '\n');
if (missed.length || warnings.some(t => t <= 0)) throw new Error('Missed a warning');
const { rewardSilver, rewardPerExtraSilver } = fleet[0].announcement;
const expected = Math.ceil((rewardSilver + (size - 1) * rewardPerExtraSilver) / size);
if (b.result !== 'victory' || b.shareMinor !== expected * 100) throw new Error('Unexpected outcome or prize');
