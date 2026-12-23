import { describe, expect, it } from 'vitest';
import { parseSyncResponse, type RosterEntry, type SyncResponse } from './protocol';
import { SyncClient, type SyncState, type TransportResponse } from './syncClient';
import { newsNames, SyncParts } from './syncParts';
import { makeEntry, makePlan, T0 } from './testing';

type Json = Record<string, unknown>;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** A short digest of the content, as backend/src/Movement/SyncParts.php makes with xxh3. */
function nameOf(json: string): string {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < json.length; i += 1) {
    a = Math.imul(a ^ json.charCodeAt(i), 16777619) >>> 0;
    b = (Math.imul(b, 33) + json.charCodeAt(i)) >>> 0;
  }
  return [a, a >>> 6, a >>> 12, b, b >>> 6, b >>> 12].map((n) => ALPHABET[n & 63]).join('');
}

/** The server's side of the exchange, from docs/movement-sync.md#small-answers. */
function encode(answer: Json, have: string): Json {
  const { serverTimeMs, leaseUntilMs, nextPollMs, roster, plan, sea, ...rest } = answer;
  const { wind: _wind, ...own } = plan as Json;
  const { merchants, ...waters } = sea as { merchants: unknown[] };
  const sections: [string, unknown][] = [['plan', own], ...Object.entries(rest), ['sea', waters]];
  for (const merchant of merchants) sections.push(['merchant', merchant]);
  for (const ship of roster as RosterEntry[]) {
    const { epoch, rev, t0, end, start, legs } = ship.plan;
    const rows = legs.map((l) => [l.ms, l.w, l.vt, l.tau, l.s]);
    sections.push(['ship', { ...ship, plan: [epoch, rev, t0, end, [start.x, start.z, start.h, start.v], rows] }]);
  }
  const held = new Set(have.match(/.{6}/g) ?? []);
  const parts: Json = {};
  let tags = '';
  for (const part of sections) {
    const tag = nameOf(JSON.stringify(part));
    tags += tag;
    if (!held.has(tag)) parts[tag] = part;
  }
  return {
    serverTimeMs,
    leaseUntilMs,
    nextPollMs,
    ...(tags === have ? {} : { tags }),
    ...(Object.keys(parts).length ? { parts } : {}),
  };
}

function answerAt(ms: number, ships: RosterEntry[], rev = 1): Json {
  const plan = makePlan({ epoch: 1, rev });
  return {
    serverTimeMs: T0 + ms,
    leaseUntilMs: T0 + ms + 50000,
    nextPollMs: 3000,
    plan,
    wind: plan.wind,
    roster: ships.map((ship) => ({ ...ship, plan: { ...ship.plan, wind: undefined } })),
    sea: { anchored: false, castMs: null, readyMs: null, merchants: [{ route: 3, slot: ships.length, startMs: 7 }] },
  };
}

/** Compared as the parsers see it: the whole answer of an old server against the rebuilt one. */
const read = (body: unknown): SyncResponse => parseSyncResponse(structuredClone(body));
const strip = (answer: SyncResponse) => ({
  ...answer,
  plan: { ...answer.plan, wind: undefined },
  roster: answer.roster.map((ship) => ({ ...ship, plan: { ...ship.plan, wind: undefined } })),
});
const same = (rebuilt: unknown, whole: Json) => expect(strip(read(rebuilt))).toEqual(strip(read(whole)));

describe('SyncParts', () => {
  it.each(newsNames)('passes on the %s news beside the parts, once', (name) => {
    const parts = new SyncParts();
    const news = { version: 2, entries: [], counters: {} };
    const first = answerAt(0, []);
    expect(parts.merge({ ...encode(first, ''), [name]: news }, '')).toMatchObject({ [name]: news });
    const { have } = parts;
    expect(parts.merge(encode(answerAt(3000, []), have), have)).not.toHaveProperty(name);
  });

  it('rebuilds the whole answer from the first poll, a change, and a poll without news', () => {
    const parts = new SyncParts();
    const first = answerAt(0, [makeEntry(2), makeEntry(3)]);
    same(parts.merge(encode(first, ''), ''), first);

    const turned = answerAt(3000, [makeEntry(2), makeEntry(3, { rev: 2, start: { x: 40 } })]);
    const change = encode(turned, parts.have);
    expect(Object.keys(change.parts as Json)).toHaveLength(1);
    same(parts.merge(change, parts.have), turned);

    const still = { ...turned, serverTimeMs: T0 + 6000 };
    const quiet = encode(still, parts.have);
    expect(Object.keys(quiet)).toEqual(['serverTimeMs', 'leaseUntilMs', 'nextPollMs']);
    same(parts.merge(quiet, parts.have), still);

    const gone = answerAt(9000, [makeEntry(3, { rev: 2, start: { x: 40 } })]);
    same(parts.merge(encode(gone, parts.have), parts.have), gone);
  });

  it('asks for everything when an answer names a part it does not hold', () => {
    const parts = new SyncParts();
    parts.merge(encode(answerAt(0, [makeEntry(2)]), ''), '');
    const answer = encode(answerAt(3000, [makeEntry(2), makeEntry(3)]), '');
    delete (answer.parts as Json)[(answer.tags as string).slice(-6)];
    expect(parts.merge(answer, parts.have)).toBeNull();
    expect(parts.have).toBe('');
  });

  it.each([null, 7, [], {}, { tags: 5 }, { tags: 'AAA' }, { tags: 'AAAAAA', parts: [] }])(
    'holds nothing after a broken answer: %j',
    (body) => {
      const parts = new SyncParts();
      const whole = parts.merge(body, '');
      expect(() => parseSyncResponse(whole)).toThrow();
      expect(parts.have).toBe('');
    },
  );

  it('passes on the whole answer of a server from before the parts', () => {
    const parts = new SyncParts();
    parts.merge(encode(answerAt(0, []), ''), '');
    const whole = answerAt(3000, [makeEntry(2)]);
    expect(parts.merge(whole, parts.have)).toBe(whole);
    expect(parts.have).toBe('');
  });

  it('never shows a wrong ship under random changes, losses and late answers', () => {
    let seed = 20261223;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const parts = new SyncParts();
    const fleet = new Map<number, RosterEntry>();
    const late: { body: Json; whole: Json; have: string }[] = [];
    let whole = 0;
    let missed = 0;
    for (let step = 0; step < 3000; step += 1) {
      const id = 2 + Math.floor(random() * 12);
      if (random() < 0.3) fleet.delete(id);
      else if (random() < 0.5) fleet.set(id, makeEntry(id, { rev: step, start: { x: Math.round(random() * 900) } }));
      const answer = answerAt(step * 3000, [...fleet.values()], 1 + Math.floor(step / 9));
      const have = parts.have;
      const sent = { body: encode(answer, have), whole: answer, have };
      const luck = random();
      if (luck < 0.15) continue; // Lost: the tab still holds what it held.
      if (luck < 0.3) {
        late.push(sent);
        continue;
      }
      // Now and then an answer that was given up on arrives instead of the new one.
      const next = (random() < 0.2 && late.splice(Math.floor(random() * late.length), 1)[0]) || sent;
      const merged = parts.merge(next.body, next.have);
      if (merged === null) missed += 1;
      else {
        same(merged, next.whole);
        whole += 1;
      }
    }
    expect(whole).toBeGreaterThan(1500);
    expect(missed).toBeGreaterThan(50);
  });
});

describe('SyncClient with parts', () => {
  /** A client on a hand-driven clock whose server is the encoder above. */
  function sail() {
    let now = 0;
    let timers: { at: number; fn: () => void }[] = [];
    const polls: string[] = [];
    const rosters: number[][] = [];
    const states: SyncState[] = [];
    let ships: RosterEntry[] = [makeEntry(2)];
    let next: 'answer' | 'lose' | 'hole' | 'unavailable' = 'answer';
    const respond = (path: string, body: Json): Promise<TransportResponse> => {
      if (path.endsWith('/join')) {
        const { plan, serverTimeMs, leaseUntilMs, nextPollMs } = answerAt(now, []);
        return Promise.resolve({ status: 200, body: { epoch: 1, plan, serverTimeMs, leaseUntilMs, nextPollMs } });
      }
      const have = body.have as string;
      polls.push(have);
      const fate = next;
      next = 'answer';
      if (fate === 'lose') return Promise.reject(new Error('offline'));
      if (fate === 'unavailable') return Promise.resolve({ status: 503, body: null });
      const answer = encode(answerAt(now, ships), have);
      if (fate === 'hole') delete answer.parts;
      return Promise.resolve({ status: 200, body: JSON.parse(JSON.stringify(answer)) as unknown });
    };
    const client = new SyncClient({
      transport: { post: (path, body) => respond(path, body as Json) },
      now: () => now,
      setTimer: (fn, ms) => {
        const timer = { at: now + ms, fn };
        timers.push(timer);
        return timer;
      },
      clearTimer: (timer) => (timers = timers.filter((t) => t !== timer)),
    });
    client.onRoster((entries) => rosters.push(entries.map((e) => e.actorId)));
    client.onState((state) => states.push(state));
    const settle = async () => {
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    };
    return {
      client,
      polls,
      rosters,
      states,
      fleet: (...ids: number[]) => (ships = ids.map((id) => makeEntry(id))),
      fate: (fate: typeof next) => (next = fate),
      async run(ms: number) {
        const end = now + ms;
        await settle();
        for (;;) {
          const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
          if (!due) break;
          timers = timers.filter((t) => t !== due);
          now = Math.max(now, due.at);
          due.fn();
          await settle();
        }
        now = end;
      },
    };
  }

  it('recovers at once by a full answer when a part is missing', async () => {
    const h = sail();
    h.client.join('sea:lab-region', 'lateen-coaster');
    await h.run(3100);
    expect(h.polls).toEqual(['']);
    h.fleet(2, 3);
    h.fate('hole');
    await h.run(3000);
    expect(h.polls).toHaveLength(3);
    expect(h.polls[1]).not.toBe('');
    expect(h.polls[2]).toBe('');
    expect(h.rosters.at(-1)).toEqual([2, 3]);
    expect(h.states).not.toContain('reconnecting');
  });

  it.each(['lose', 'unavailable'] as const)('asks for everything after a poll without an answer: %s', async (fate) => {
    const h = sail();
    h.client.join('sea:lab-region', 'lateen-coaster');
    await h.run(6100);
    expect(h.polls.at(-1)).not.toBe('');
    h.fleet(3);
    h.fate(fate);
    await h.run(6100);
    expect(h.polls[3]).toBe('');
    expect(h.rosters.at(-1)).toEqual([3]);
    expect(h.client.state).toBe('live');
  });
});
