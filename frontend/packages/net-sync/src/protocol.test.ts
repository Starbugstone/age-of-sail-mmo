import { describe, expect, it } from 'vitest';
import {
  isNewerPlan,
  MAX_ACTOR_NAME_LENGTH,
  parseApiError,
  parseIntentResponse,
  parseJoinResponse,
  parseLeaveResponse,
  parsePlan,
  parseSyncResponse,
  parseVoyage,
  parseVoyageResponse,
  parseWind,
  ProtocolError,
} from './protocol';
import { newsNames } from './syncParts';
import { makeEntry, makePlan, T0 } from './testing';

/** The example plan of docs/movement-sync.md, as JSON text so nothing is typed before parsing. */
const DOC_PLAN = `{
  "v": 1, "actorId": 12, "sceneId": "sea:mediterranean", "epoch": 3, "rev": 17,
  "t0": 1797163200000,
  "start": { "x": 400.0, "z": -200.0, "h": 0.07516, "v": 4.4 },
  "legs": [
    { "ms": 900, "w": -0.25, "vt": 4.1, "tau": 13, "s": 1.35 },
    { "ms": 28200, "w": 0, "vt": 4.9, "tau": 4.4, "s": 4.3 }
  ],
  "endMs": 1797163229100,
  "end": "open",
  "wind": { "rev": 4471, "fromDeg": 244, "kn": 13, "sea": "breeze", "source": "met-norway", "stale": false },
  "intent": { "seq": 4, "headingDeg": 90, "sails": "full", "rowing": false }
}`;

const docPlan = (): Record<string, unknown> => JSON.parse(DOC_PLAN) as Record<string, unknown>;
const legsOf = (legs: Record<string, unknown>[]): Record<string, unknown> => {
  const t0 = 1797163200000;
  const total = legs.reduce((sum, leg) => sum + (typeof leg.ms === 'number' ? leg.ms : 0), t0);
  return { ...docPlan(), legs, endMs: total };
};
const leg = (patch: Record<string, unknown>): Record<string, unknown> => ({
  ms: 900,
  w: -0.25,
  vt: 4.1,
  tau: 13,
  s: 1.35,
  ...patch,
});

describe('parsePlan', () => {
  it('accepts a ship contact stop for both the owner and observers', () => {
    const { intent, ...seen } = docPlan();
    expect(parsePlan({ ...seen, intent, end: 'contact' }).end).toBe('contact');
    expect(parsePlan({ ...seen, end: 'contact' }).end).toBe('contact');
  });

  it('accepts the documented plan', () => {
    const plan = parsePlan(JSON.parse(DOC_PLAN));
    expect(plan.actorId).toBe(12);
    expect(plan.legs).toHaveLength(2);
    expect(plan.intent).toEqual({ seq: 4, headingDeg: 90, sails: 'full', rowing: false });
    expect(plan.wind?.rev).toBe(4471);
    expect(plan.wind?.source).toBe('met-norway');
    expect(plan.wind?.stale).toBe(false);
  });

  it('accepts a plan without intent, as sent for other captains, and an empty plan at rest', () => {
    const { intent: _intent, ...other } = docPlan();
    expect(parsePlan(other).intent).toBeUndefined();
    expect(parsePlan(legsOf([])).legs).toEqual([]);
  });

  it('drops fields it does not know', () => {
    expect(parsePlan({ ...docPlan(), email: 'a@b.c' })).not.toHaveProperty('email');
  });

  it.each([
    ['not an object', null],
    ['an array', []],
    ['unknown version', { ...docPlan(), v: 2 }],
    ['missing start', { ...docPlan(), start: undefined }],
    ['non-finite position', { ...docPlan(), start: { x: Number.NaN, z: 0, h: 0, v: 0 } }],
    ['numeric string', { ...docPlan(), start: { x: '400', z: 0, h: 0, v: 0 } }],
    ['fractional t0', { ...docPlan(), t0: 1797163200000.5 }],
    ['endMs that is not t0 plus the legs', { ...docPlan(), endMs: 1797163229101 }],
    ['unknown end reason', { ...docPlan(), end: 'sunk' }],
    ['legs not an array', { ...docPlan(), legs: {} }],
    ['zero-length leg', legsOf([leg({ ms: 0 })])],
    ['negative leg', legsOf([leg({ ms: -5 })])],
    ['fractional leg', legsOf([leg({ ms: 900.5 })])],
    ['zero tau', legsOf([leg({ tau: 0 })])],
    ['negative tau', legsOf([leg({ tau: -1 })])],
    ['infinite yaw rate', legsOf([leg({ w: Number.POSITIVE_INFINITY })])],
    ['unknown sail setting', { ...docPlan(), intent: { seq: 4, headingDeg: 90, sails: 'goosewing', rowing: false } }],
    ['negative seq', { ...docPlan(), intent: { seq: -1, headingDeg: 90, sails: 'full', rowing: false } }],
    ['rowing not a boolean', { ...docPlan(), intent: { seq: 1, headingDeg: 90, sails: 'full', rowing: 1 } }],
    ['bad wind', { ...docPlan(), wind: { rev: 1.5, fromDeg: 244, kn: 13, sea: 'breeze' } }],
    ['negative epoch', { ...docPlan(), epoch: -1 }],
    ['sceneId not a string', { ...docPlan(), sceneId: 7 }],
  ])('rejects %s', (_name, value) => {
    expect(() => parsePlan(value)).toThrow(ProtocolError);
  });

  it('names the field that failed', () => {
    try {
      parsePlan(legsOf([leg({}), leg({ tau: 0 })]));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ProtocolError);
      expect(error instanceof ProtocolError ? error.path : '').toBe('plan.legs[1].tau');
    }
  });

  it('bounds the number of legs', () => {
    const many = Array.from({ length: 600 }, () => leg({}));
    expect(() => parsePlan(legsOf(many))).toThrow(ProtocolError);
  });
});

describe('response parsers', () => {
  const plan = makePlan();
  const wind = { rev: 1, fromDeg: 10, kn: 12, sea: 'breeze' };

  it('retains the selected figure of visiting captains and drops unknown outfit fields', () => {
    const town = { port: 'gn-3164603', x: 0, z: 0, heading: 0, look: { female: true, beard: false, purse: 500 } };
    const roster = [{ ...makeEntry(7), town }];
    const body = { serverTimeMs: T0, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan, wind, roster };
    expect(parseSyncResponse(body).roster[0]?.town?.look).toEqual({ female: true, beard: false });
  });

  it.each(newsNames)('hands on the %s news of a poll', (name) => {
    const news = { version: 3 };
    const body = { serverTimeMs: T0, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan, wind, roster: [] };
    expect(parseSyncResponse({ ...body, [name]: news })[name]).toEqual(news);
    expect(parseSyncResponse(body)).not.toHaveProperty(name);
  });

  it('parses a join answer', () => {
    const body = { serverTimeMs: T0, epoch: 3, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan };
    expect(parseJoinResponse(body)).toEqual(body);
    expect(() => parseJoinResponse({ ...body, nextPollMs: 0 })).toThrow(ProtocolError);
    expect(() => parseJoinResponse({ ...body, serverTimeMs: 1.5 })).toThrow(ProtocolError);
    expect(() => parseJoinResponse({ ...body, plan: null })).toThrow(ProtocolError);
  });

  it('keeps ship condition private to the owner and ignores bad reports without losing the helm', () => {
    const join = { serverTimeMs: T0, epoch: 3, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan };
    const sea = { anchored: false, castMs: null, readyMs: null, merchants: [] };
    const condition = { hullId: 'hero-merchant', hull: 35, revision: 7, pricePerPointMinor: 125 };
    const sync = (value: unknown) =>
      parseSyncResponse({ ...join, sea: { ...sea, condition: value }, wind, roster: [{ ...makeEntry(2), condition }] });
    expect(parseJoinResponse({ ...join, condition }).condition).toEqual(condition);
    expect(sync(condition).sea?.condition).toEqual(condition);
    expect(sync(condition).roster[0]).not.toHaveProperty('condition');
    for (const bad of [
      { hull: 34 },
      { hull: 101 },
      { hull: 62.5 },
      { hullId: '' },
      { revision: -1 },
      { revision: 0.1 },
      { pricePerPointMinor: 0 },
      { pricePerPointMinor: 0.5 },
      { pricePerPointMinor: Number.MAX_SAFE_INTEGER },
    ]) {
      expect(sync({ ...condition, ...bad }).sea).toEqual(sea);
      expect(parseJoinResponse({ ...join, condition: { ...condition, ...bad } })).toEqual(join);
    }
  });

  it('parses an intent answer', () => {
    const body = { outcome: 'stale', serverTimeMs: T0, leaseUntilMs: T0 + 35000, plan };
    expect(parseIntentResponse(body)).toEqual(body);
    expect(() => parseIntentResponse({ ...body, outcome: 'maybe' })).toThrow(ProtocolError);
  });

  it('bounds local displacement, gun stations and distant battery counts', () => {
    const sea = {
      anchored: false,
      castMs: null,
      readyMs: null,
      merchants: [],
      loadPermille: 42,
      refits: ['sweeps', 'gun-4-1', 'gun-6-2', 'gun-4-3'],
    };
    const body = {
      serverTimeMs: T0,
      leaseUntilMs: T0 + 35000,
      nextPollMs: 3000,
      plan,
      wind,
      sea,
      roster: [{ ...makeEntry(2), gunPairs: 3 }],
    };
    expect(parseSyncResponse(body)).toMatchObject({ sea, roster: [{ gunPairs: 3 }] });
    for (const wear of ['scarred', 'battered', undefined, 35, 'unknown']) {
      const peer = { ...makeEntry(2), kind: 'captain', wear };
      const roster = parseSyncResponse({ ...body, roster: [peer, { ...peer, actorId: 3, kind: 'guest' }] }).roster;
      expect(roster[0]?.wear).toBe(wear === 'scarred' || wear === 'battered' ? wear : undefined);
      expect(roster[1]?.wear).toBeUndefined();
    }
    for (const override of [
      { loadPermille: 1001 },
      { loadPermille: -1 },
      { refits: ['gun-6-5'] },
      { refits: ['gun-6-1', 'gun-4-1'] },
    ]) {
      expect(() => parseSyncResponse({ ...body, sea: { ...sea, ...override } })).toThrow(ProtocolError);
    }
    expect(() => parseSyncResponse({ ...body, roster: [{ ...makeEntry(2), gunPairs: 5 }] })).toThrow(ProtocolError);
  });

  it('accepts installed gear only once per known refit', () => {
    const body = { serverTimeMs: T0, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan, wind, roster: [] };
    const sea = { anchored: false, castMs: null, readyMs: null, merchants: [], refits: ['sweeps', 'canvas'] };
    expect(parseSyncResponse({ ...body, sea }).sea).toEqual(sea);
    for (const refits of [['sweeps', 'sweeps'], ['fake'], ['canvas', 'sweeps', 'canvas'], 'sweeps'])
      expect(() => parseSyncResponse({ ...body, sea: { ...sea, refits } })).toThrow(ProtocolError);
  });

  it('keeps the weather sample and fishing plan together and bounds speed', () => {
    const body = { serverTimeMs: T0, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan, wind, roster: [] };
    const merchant = { route: 0, slot: 2, startMs: T0, sampleMs: T0 + 500, pace: 0, departedAt: T0 };
    const sea = {
      anchored: false,
      castMs: null,
      readyMs: null,
      merchants: [merchant],
      fishing: [{ port: 'venice', tick: 100, legMs: 1350000 }],
    };
    expect(parseSyncResponse({ ...body, sea }).sea).toEqual(sea);
    for (const pace of [-1, 121])
      expect(() => parseSyncResponse({ ...body, sea: { ...sea, merchants: [{ ...merchant, pace }] } })).toThrow(
        ProtocolError,
      );
  });

  it('accepts assigned merchant identities and rejects unknown hulls', () => {
    const body = { serverTimeMs: T0, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan, wind, roster: [] };
    const npc = { id: 1200000, name: 'West Petrel', hullId: 'lateen-coaster' };
    const sea = { anchored: false, castMs: null, readyMs: null, merchants: [{ route: 0, slot: 0, startMs: T0, npc }] };
    expect(parseSyncResponse({ ...body, sea }).sea).toEqual(sea);
    npc.hullId = 'unknown';
    expect(() => parseSyncResponse({ ...body, sea })).toThrow(ProtocolError);
  });

  it('parses a sync answer with its roster', () => {
    const roster = [makeEntry(7), makeEntry(9)];
    const body = { serverTimeMs: T0, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan, wind, roster };
    expect(parseSyncResponse(body)).toEqual(body);
    expect(() => parseSyncResponse({ ...body, roster: undefined })).toThrow(ProtocolError);
    expect(() => parseSyncResponse({ ...body, wind: undefined })).toThrow(ProtocolError);
    expect(() => parseSyncResponse({ ...body, roster: [{ ...makeEntry(7), name: 5 }] })).toThrow(ProtocolError);
    expect(() => parseSyncResponse({ ...body, roster: [{ ...makeEntry(7), plan: { ...plan, end: 'x' } }] })).toThrow(
      /sync\.roster\[0\]\.plan\.end/,
    );
  });

  it('reads the optional away flag of a captain on an offline voyage', () => {
    const body = (extra: Record<string, unknown>) => ({
      serverTimeMs: T0,
      leaseUntilMs: T0 + 35000,
      nextPollMs: 3000,
      plan,
      wind,
      roster: [{ ...makeEntry(7), ...extra }],
    });
    expect(parseSyncResponse(body({})).roster[0]).not.toHaveProperty('away');
    expect(parseSyncResponse(body({ away: true })).roster[0]?.away).toBe(true);
    expect(parseSyncResponse(body({ away: false })).roster[0]?.away).toBe(false);
    expect(() => parseSyncResponse(body({ away: 'yes' }))).toThrow(/sync\.roster\[0\]\.away/);
    expect(() => parseSyncResponse(body({ away: null }))).toThrow(ProtocolError);
  });

  it('reads the calling others see and drops anything else in its place', () => {
    const body = { serverTimeMs: T0, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan: makePlan(), wind };
    for (const calling of ['3.2', undefined, '3.2.1', 'pirate', 32]) {
      const { roster } = parseSyncResponse({ ...body, roster: [{ ...makeEntry(2), calling }] });
      expect(roster[0]?.calling).toBe(calling === '3.2' ? calling : undefined);
    }
  });

  it('reads each roster ship as a captain or a guest with its label', () => {
    const guest = { ...makeEntry(9), kind: 'guest', name: 'Guest 4821' };
    const body = {
      serverTimeMs: T0,
      leaseUntilMs: T0 + 35000,
      nextPollMs: 3000,
      plan,
      wind,
      roster: [makeEntry(7), guest],
    };
    const parsed = parseSyncResponse(body);
    expect(parsed.roster.map((e) => [e.actorId, e.kind, e.name])).toEqual([
      [7, 'captain', 'Captain 7'],
      [9, 'guest', 'Guest 4821'],
    ]);
    const withKind = (kind: unknown) => ({ ...body, roster: [{ ...makeEntry(7), kind }] });
    expect(() => parseSyncResponse(withKind(undefined))).toThrow(/sync\.roster\[0\]\.kind/);
    expect(() => parseSyncResponse(withKind('admiral'))).toThrow(/expected one of captain, guest/);
    expect(() => parseSyncResponse(withKind('GUEST'))).toThrow(ProtocolError);
    expect(() => parseSyncResponse(withKind(1))).toThrow(ProtocolError);
    const named = (name: string) => ({ ...body, roster: [{ ...makeEntry(7), name }] });
    expect(parseSyncResponse(named('x'.repeat(MAX_ACTOR_NAME_LENGTH))).roster[0]?.name).toHaveLength(64);
    expect(() => parseSyncResponse(named('x'.repeat(MAX_ACTOR_NAME_LENGTH + 1)))).toThrow(/sync\.roster\[0\]\.name/);
  });

  it('parses leave and error bodies', () => {
    expect(parseLeaveResponse({ serverTimeMs: T0 })).toEqual({ serverTimeMs: T0 });
    expect(() => parseLeaveResponse({})).toThrow(ProtocolError);
    expect(parseApiError({ error: { code: 'superseded', message: 'Another tab took over.' } }).error.code).toBe(
      'superseded',
    );
    expect(() => parseApiError({ error: 'superseded' })).toThrow(ProtocolError);
    expect(() => parseApiError('<html>')).toThrow(ProtocolError);
    expect(parseApiError({ error: { code: 'route_blocked', message: 'Land ahead.', leg: 2 } }).error.leg).toBe(2);
    expect(() => parseApiError({ error: { code: 'route_blocked', message: 'x', leg: -1 } })).toThrow(ProtocolError);
  });
});

describe('wind', () => {
  const wind = { rev: 4, fromDeg: 240, kn: 18, sea: 'breeze', source: 'met-norway', stale: false };
  it('reads the observed sky when the server has a cloud reading', () => {
    expect(parseWind({ ...wind, cloud: 0.82, rain: 1.4 })).toEqual({ ...wind, cloud: 0.82, rain: 1.4 });
    expect(parseWind(wind)).toEqual(wind);
  });

  it('refuses a cloud fraction outside 0–1 and negative rain', () => {
    expect(() => parseWind({ ...wind, cloud: 1.2, rain: 0 })).toThrow(/wind\.cloud/);
    expect(() => parseWind({ ...wind, cloud: 0.5, rain: -1 })).toThrow(/wind\.rain/);
    expect(() => parseWind({ ...wind, cloud: 0.5 })).toThrow(/wind\.rain/);
  });
});

describe('voyages', () => {
  const plan = makePlan();
  // The answer of docs/api.md, as the server sends it (whole floats arrive as integers).
  const sailing = {
    status: 'sailing',
    waypoints: [
      { x: 320509, z: -184023 },
      { x: 330000.5, z: -190000 },
    ],
    currentIndex: 0,
    remainingSeconds: 1780,
    progress: 0.8312,
    distanceSailedM: 136407.2,
    rev: 1,
  };

  it('parses a voyage report and its end', () => {
    expect(parseVoyage(sailing)).toEqual(sailing);
    const arrived = {
      ...sailing,
      status: 'arrived',
      currentIndex: 2,
      remainingSeconds: 0,
      progress: 1,
      arrivedAtMs: T0,
    };
    expect(parseVoyage(arrived)).toEqual(arrived);
    const stopped = { ...sailing, status: 'stopped', remainingSeconds: null, arrivedAtMs: T0 };
    expect(parseVoyage(stopped).remainingSeconds).toBeNull();
    expect(parseVoyage({ status: 'cancelled', rev: 3 })).toEqual({
      status: 'cancelled',
      rev: 3,
      waypoints: [],
      currentIndex: 0,
      remainingSeconds: null,
      progress: 0,
      distanceSailedM: 0,
    });
  });

  it('refuses a report that is not the documented shape', () => {
    expect(() => parseVoyage({ ...sailing, status: 'drifting' })).toThrow(/voyage\.status/);
    expect(() => parseVoyage({ ...sailing, currentIndex: 3 })).toThrow(/currentIndex/);
    expect(() => parseVoyage({ ...sailing, progress: 1.5 })).toThrow(/progress/);
    expect(() => parseVoyage({ ...sailing, waypoints: [{ x: 'a', z: 0 }] })).toThrow(/waypoints\[0\]\.x/);
    expect(() => parseVoyage({ ...sailing, remainingSeconds: 1.5 })).toThrow(ProtocolError);
  });

  it('parses join, sync and voyage answers that carry a voyage, and away captains', () => {
    const join = { serverTimeMs: T0, epoch: 3, leaseUntilMs: T0 + 35000, nextPollMs: 3000, plan, voyage: sailing };
    expect(parseJoinResponse(join)).toEqual(join);
    const away = { ...makeEntry(7), away: true, plan: { ...makePlan({ actorId: 7 }), end: 'arrived' } };
    const roster = [makeEntry(9), away];
    const sync = {
      serverTimeMs: T0,
      leaseUntilMs: T0 + 35000,
      nextPollMs: 3000,
      plan,
      wind: { rev: 1, fromDeg: 10, kn: 12, sea: 'breeze' },
      roster,
      voyage: sailing,
    };
    expect(parseSyncResponse(sync)).toEqual(sync);
    const answer = { serverTimeMs: T0, leaseUntilMs: T0 + 35000, plan, voyage: sailing };
    expect(parseVoyageResponse(answer)).toEqual(answer);
    expect(() => parseVoyageResponse({ ...answer, voyage: undefined })).toThrow(ProtocolError);
  });
});

describe('isNewerPlan', () => {
  it('orders by epoch first, then revision', () => {
    expect(isNewerPlan({ epoch: 1, rev: 1 }, null)).toBe(true);
    expect(isNewerPlan({ epoch: 2, rev: 1 }, { epoch: 1, rev: 9 })).toBe(true);
    expect(isNewerPlan({ epoch: 2, rev: 4 }, { epoch: 2, rev: 3 })).toBe(true);
    expect(isNewerPlan({ epoch: 2, rev: 3 }, { epoch: 2, rev: 3 })).toBe(false);
    expect(isNewerPlan({ epoch: 1, rev: 99 }, { epoch: 2, rev: 3 })).toBe(false);
  });
});
