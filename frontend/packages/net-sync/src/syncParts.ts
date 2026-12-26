/**
 * Puts a sync answer back together (docs/movement-sync.md#small-answers). The server names every
 * part of an answer by a digest of its content and sends only the parts this tab did not list as
 * held. The result has the documented whole shape, still unchecked: the parsers of protocol.ts
 * come next. No imports, so tools/sync runs this very file under Node.
 */

/**
 * What an answer may carry beside its own business: a change in the captain's log, stories, officers
 * or commission, or a new state of the town crisis. The page reads them (`passNews`), so both readers of a poll hand
 * on every name in this list and look into none.
 */
export const newsNames = ['log', 'story', 'company', 'calling', 'crisis'] as const;
export type News = Partial<Record<(typeof newsNames)[number], unknown>>;
export const newsOf = (answer: Readonly<Record<string, unknown>>): News =>
  Object.fromEntries(newsNames.flatMap((name) => (answer[name] === undefined ? [] : [[name, answer[name]]])));

/** Characters in one part name. */
const TAG_LENGTH = 6;

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Another ship's plan travels as `[epoch, rev, t0, end, [x, z, h, v], [[ms, w, vt, tau, s], …]]`. */
function wholeShip(ship: unknown, sceneId: unknown): unknown {
  if (!isObject(ship) || !Array.isArray(ship.plan)) return ship;
  const [epoch, rev, t0, end, start, rows] = ship.plan as unknown[];
  if (!Array.isArray(start) || !Array.isArray(rows)) return ship;
  const [x, z, h, v] = start as unknown[];
  const legs = rows.map((row: unknown) => {
    const [ms, w, vt, tau, s] = Array.isArray(row) ? (row as unknown[]) : [];
    return { ms, w, vt, tau, s };
  });
  const endMs = legs.reduce((at, leg) => at + Number(leg.ms), Number(t0));
  return {
    ...ship,
    plan: { v: 1, actorId: ship.actorId, sceneId, epoch, rev, t0, start: { x, z, h, v }, legs, endMs, end },
  };
}

export class SyncParts {
  private names = '';
  private parts = new Map<string, unknown>();

  /** What the next poll sends as `have`. Empty asks for everything. */
  get have(): string {
    return this.names;
  }

  /** Hold nothing: the next answer is then complete. */
  reset(): void {
    this.names = '';
    this.parts.clear();
  }

  /**
   * The whole answer to a poll that sent `have`, or null when it names a part this tab does not
   * hold. Everything is then forgotten, so the next poll asks for a complete answer.
   */
  merge(body: unknown, have: string): unknown {
    // A server from before the parts existed answers in full.
    if (!isObject(body) || 'roster' in body) {
      this.reset();
      return body;
    }
    const names = typeof body.tags === 'string' ? body.tags : have;
    const sent = isObject(body.parts) ? body.parts : {};
    const parts = new Map<string, unknown>();
    for (let at = 0; at < names.length; at += TAG_LENGTH) {
      const name = names.slice(at, at + TAG_LENGTH);
      const part = Object.hasOwn(sent, name) ? sent[name] : this.parts.get(name);
      if (part === undefined) {
        this.reset();
        return null;
      }
      parts.set(name, part);
    }
    if (parts.size === 0) {
      this.reset();
      return null;
    }
    this.names = names;
    this.parts = parts;
    return this.whole(body);
  }

  private whole(head: JsonObject): JsonObject {
    const answer: JsonObject = {
      serverTimeMs: head.serverTimeMs,
      leaseUntilMs: head.leaseUntilMs,
      nextPollMs: head.nextPollMs,
    };
    // News is told once and never held.
    Object.assign(answer, newsOf(head));
    const ships: unknown[] = [];
    const merchants: unknown[] = [];
    let waypoints: unknown;
    for (const part of this.parts.values()) {
      if (!Array.isArray(part)) continue;
      const [section, value] = part as unknown[];
      if (section === 'ship') ships.push(value);
      else if (section === 'merchant') merchants.push(value);
      else if (section === 'waypoints') waypoints = value;
      else if (typeof section === 'string') answer[section] = value;
    }
    const sceneId = isObject(answer.plan) ? answer.plan.sceneId : undefined;
    answer.roster = ships.map((ship) => wholeShip(ship, sceneId));
    if (isObject(answer.sea)) answer.sea = { ...answer.sea, merchants };
    if (isObject(answer.voyage)) answer.voyage = { ...answer.voyage, waypoints };
    return answer;
  }
}
