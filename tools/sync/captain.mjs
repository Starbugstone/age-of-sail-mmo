// One signed-in captain: session, server-clock estimate, own plan and last roster.
// Requests are serialised per captain, like the game client's single request in flight.
import { ClockEstimator } from './clock.mjs';
import { ApiClient, wallNow } from './http.mjs';
import { SyncParts } from '../../frontend/packages/net-sync/src/syncParts.ts';
import { PlanStream, evaluatePlan, planProblems } from './plan.mjs';

export class Captain {
  epoch = null;
  seq = 0;
  nextPollMs = 3000;
  leaseUntilMs = null;
  roster = [];
  wind = null;
  actorId = null;
  planProblems = [];
  #parts = new SyncParts();
  #queue = Promise.resolve();

  constructor({ label, email, name, password, baseUrl, metrics, delayMs = null }) {
    Object.assign(this, { label, email, name, password, baseUrl, metrics, delayMs });
    this.clock = new ClockEstimator();
    this.own = new PlanStream();
    this.api = new ApiClient({ baseUrl, delayMs });
  }

  get plan() {
    return this.own.plan;
  }

  serverNow(localMs = wallNow()) {
    return this.clock.serverNow(localMs);
  }

  /** Own pose from the confirmed plan at this captain's estimate of server time. */
  pose(localMs = wallNow()) {
    return this.plan ? evaluatePlan(this.plan, this.serverNow(localMs)) : null;
  }

  async login() {
    const response = await this.api.post('/api/v1/auth/login', { email: this.email, password: this.password });
    this.metrics.record('login', response.ms, response.status, response.code);
    return response;
  }

  join(sceneId, hullId) {
    return this.#call('join', { sceneId, hullId }, (body) => {
      this.epoch = body.epoch;
      this.seq = 0;
    });
  }

  /** seq defaults to the next one; pass the previous seq to replay a lost response. */
  intent({ headingDeg, sails, rowing = false }, seq = this.seq + 1) {
    this.seq = Math.max(this.seq, seq);
    return this.#call('intent', { epoch: this.epoch, seq, headingDeg, sails, rowing });
  }

  /** Polls like the game client: parts already held are left out of the answer. */
  sync(epoch = this.epoch) {
    const { have } = this.#parts;
    return this.#call('sync', { epoch, have }, (body) => {
      this.roster = body.roster ?? [];
      this.wind = body.wind ?? this.wind;
    });
  }

  leave() {
    return this.#call('leave', { epoch: this.epoch });
  }

  #call(endpoint, body, onOk = null) {
    const run = async () => {
      const response = await this.api.post(`/api/v1/movement/${endpoint}`, body);
      this.metrics.record(endpoint, response.ms, response.status, response.code);
      if (!response.ok || response.body === null) return response;
      // The rest of the harness reads the whole answer.
      if (endpoint === 'sync') response.body = this.#parts.merge(response.body, body.have);
      if (response.body === null) return response;
      const answer = response.body;
      if (Number.isFinite(answer.serverTimeMs)) this.clock.addSample(response.sentAt, answer.serverTimeMs, response.receivedAt);
      onOk?.(answer);
      if (Number.isFinite(answer.nextPollMs)) this.nextPollMs = answer.nextPollMs;
      let wrote = null;
      if (answer.plan) {
        for (const problem of planProblems(answer.plan)) this.planProblems.push({ endpoint, rev: answer.plan.rev, problem });
        this.actorId = answer.plan.actorId ?? this.actorId;
        response.planChange = this.own.accept(answer.plan, answer.serverTimeMs);
        if (response.planChange.kind === 'first' || response.planChange.kind === 'newer') wrote = 'planWrites';
        // Why the server reissued on a poll: the end reason of the plan it replaced.
        if (endpoint === 'sync' && response.planChange.kind === 'newer') this.metrics.bump(`renewals after end=${response.planChange.previous.end}`);
      }
      if (Number.isFinite(answer.leaseUntilMs)) {
        if (wrote === null && this.leaseUntilMs !== null && answer.leaseUntilMs !== this.leaseUntilMs) wrote = 'leaseWrites';
        this.leaseUntilMs = answer.leaseUntilMs;
      }
      if (wrote !== null) this.metrics.bump(wrote);
      return response;
    };
    const result = this.#queue.then(run);
    this.#queue = result.catch(() => {});
    return result;
  }
}
