import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LabTradeAuthority } from './authority';
import { patrol } from './patrol';
import { loadLabSettlementControl } from './settlementControl';
import { ALL_FEATURES, buildSnapshot } from './snapshot';
import { data, FakeShip, MemoryStorage, moored, shoal, torre, velastra } from './testSupport';

const GOLDEN = new URL('./snapshot.golden.json', import.meta.url);

/** Fixed sessions whose snapshots were recorded before `buildSnapshot` left the authority class. */
function scenarios() {
  const setup = () => {
    const ship = Object.assign(new FakeShip(), { boardingRoll: () => 1 });
    const storage = new MemoryStorage();
    return { ship, storage, a: new LabTradeAuthority(data, ship, storage) };
  };
  const tick = (a: LabTradeAuthority, ship: FakeShip, seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 20); i++) {
      ship.time += 0.05;
      a.observe(0.05);
    }
  };
  return {
    fresh: () => setup().a,
    dockedWithCargo: () => {
      const { a, ship } = setup();
      ship.time = 42;
      expect(a.dock().ok).toBe(true);
      expect(a.trade({ side: 'buy', commodityId: 'olive-oil', quantity: 20 }).ok).toBe(true);
      expect(a.trade({ side: 'buy', commodityId: 'grain', quantity: 5 }).ok).toBe(true);
      expect(a.transfer({ direction: 'deposit', commodityId: 'grain', quantity: 3 }).ok).toBe(true);
      a.showGuide(false);
      return a;
    },
    nearTorreTooFast: () => {
      const { a, ship } = setup();
      ship.ship = moored(torre.harbour, 4);
      ship.time = 300;
      a.observe();
      return a;
    },
    netsOut: () => {
      const { a, ship } = setup();
      ship.ship = moored(shoal.centre);
      ship.bout = true;
      ship.time = 100;
      expect(a.cast().ok).toBe(true);
      ship.time = 130;
      return a;
    },
    patrolPursuit: () => {
      const { a, ship } = setup();
      ship.ship = moored({ x: patrol.centre.x + patrol.radiusM, z: patrol.centre.z });
      a.observe();
      tick(a, ship, 2);
      return a;
    },
    rescueContract: () => {
      const { a, ship } = setup();
      expect(a.contract({ action: 'accept', kind: 'rescue', id: 1 }).ok).toBe(true);
      ship.ship = moored({ x: velastra.harbour.x + 600, z: velastra.harbour.z });
      ship.time = 20;
      a.observe();
      return a;
    },
  } satisfies Record<string, () => LabTradeAuthority>;
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('buildSnapshot', () => {
  it('matches the snapshots recorded before the extraction', () => {
    const recorded = Object.fromEntries(
      Object.entries(scenarios()).map(([name, run]) => {
        const { features, pending, ...rest } = run().snapshot();
        expect(features).toEqual(ALL_FEATURES);
        expect(pending).toBe(false);
        return [name, plain(rest)];
      }),
    );
    if (process.env.AOS_RECORD_SNAPSHOT_GOLDEN) writeFileSync(GOLDEN, JSON.stringify(recorded, null, 2) + '\n');
    const golden = JSON.parse(readFileSync(GOLDEN, 'utf8')) as Record<string, object>;
    expect(Object.keys(recorded)).toEqual(Object.keys(golden));
    for (const [name, snapshot] of Object.entries(recorded)) expect(snapshot, name).toEqual(golden[name]);
  });

  it('builds the same read model from a mirrored save, labelled with the server context', () => {
    const ship = new FakeShip();
    const lab = scenarios().dockedWithCargo();
    const features = { ...ALL_FEATURES, fishing: false, contracts: false, patrol: false, piracy: false, repair: false };
    const context = {
      control: loadLabSettlementControl(data),
      events: undefined,
      lastDefeat: null,
      persisted: true,
      loadProblem: null,
      lastMessage: lab.snapshot().lastMessage,
    };
    const offline = buildSnapshot(data, lab.state(), ship, lab.now(), context);
    expect(plain(offline)).toEqual(plain(lab.snapshot()));
    const online = buildSnapshot(data, lab.state(), ship, lab.now(), {
      ...context,
      authority: 'server',
      features,
      pending: true,
    });
    expect(online).toEqual({ ...offline, authority: 'server', features, pending: true });
  });
});
