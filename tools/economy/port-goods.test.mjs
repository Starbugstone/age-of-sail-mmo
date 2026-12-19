import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, km, load, manifest, render } from './port-goods.mjs';

const sources = load();
const table = build(sources);

test('the committed port-goods table is what the generator builds', () => {
  const committed = readFileSync(new URL('../../shared/data/economy/port-goods.json', import.meta.url), 'utf8');
  assert.equal(committed, render(table), 'Run node tools/economy/port-goods.mjs');
});

test('every good has origins and distant buyers, and luxuries sell only in larger ports', () => {
  const rank = Object.fromEntries(sources.towns.map((t) => [t.id, t.rank]));
  assert.deepEqual(Object.keys(table).sort(), Object.keys(rank).sort());
  for (const good of sources.catalogue.goods) {
    const makers = Object.keys(table).filter((id) => table[id].makes.includes(good.id));
    const buyers = Object.keys(table).filter((id) => table[id].wants.includes(good.id));
    assert.ok(makers.length >= 2, good.id + ' needs at least two origins');
    assert.ok(buyers.length >= 20, good.id + ' needs buyers');
    if (good.class === 'luxury') assert.ok(buyers.every((id) => rank[id] <= 2), good.id);
  }
  for (const [id, row] of Object.entries(table)) {
    assert.ok(row.staples.includes(row.export) && row.staples.includes(row.import), id);
    assert.equal(row.staples.length, sources.catalogue.staplesByRank[rank[id] - 1], id);
    assert.ok(row.makes.length <= sources.catalogue.maxMade, id);
    assert.deepEqual(row.makes.filter((g) => row.wants.includes(g)), [], id);
  }
});

test('a wanting town pays a premium that rises with its distance from the nearest maker', () => {
  const { wantBias, wantFarBias, wantDistanceKm, wantFarKm } = sources.catalogue;
  const top = wantFarBias - wantBias;
  let far = 0;
  for (const good of sources.catalogue.goods) {
    const makers = sources.towns.filter((t) => table[t.id].makes.includes(good.id));
    const buyers = sources.towns
      .filter((t) => table[t.id].wants.includes(good.id))
      .map((t) => ({ id: t.id, km: Math.min(...makers.map((m) => km(m, t))), premium: table[t.id].premium?.[good.id] ?? 0 }))
      .sort((a, b) => a.km - b.km);
    for (const [i, b] of buyers.entries()) {
      assert.ok(b.km >= wantDistanceKm, good.id + ' at ' + b.id);
      assert.ok(Number.isInteger(b.premium) && b.premium >= 0 && b.premium <= top, good.id + ' at ' + b.id);
      if (b.km >= wantFarKm + 1) assert.equal(b.premium, top, good.id + ' at ' + b.id);
      if (i) assert.ok(b.premium >= buyers[i - 1].premium, good.id + ' at ' + b.id);
      if (b.premium === top) far++;
    }
  }
  // No premium is listed for a good the town does not want.
  for (const t of sources.towns)
    assert.deepEqual(Object.keys(table[t.id].premium ?? {}).filter((id) => !table[t.id].wants.includes(id)), [], t.id);
  assert.ok(far > 100, 'some buyers are beyond wantFarKm');
});

test('freight pairs matching cargo across shuttles and the last leg home, excluding coastal calls', () => {
  const town = { staples: ['grain', 'salt'], makes: [], wants: [] };
  const ports = {
    a: { ...town, export: 'grain', import: 'salt' },
    b: { ...town, import: 'grain' },
    c: { ...town, export: 'salt' },
  };
  const shuttle = { a: 'a', b: 'b', outbound: 'grain', inbound: 'salt' };
  const stops = [
    { port: 'a', goods: 'grain' },
    { port: 'b', goods: 'glass' }, // No listing at either end.
    { port: 'c', goods: 'salt' },
  ];
  const routes = [
    { ...shuttle, tier: 'coastal' },
    { ...shuttle, tier: 'regional' },
    { stops, tier: 'trunk' },
    { ...shuttle, tier: 'trunk', outbound: 'salt', inbound: 'grain' }, // Against both roles.
  ];
  const freight = { regional: 3, trunk: 8, directMultiplier: 2 };
  assert.deepEqual(manifest(ports, { shipping: { routes }, markets: { freight } }), {
    1: { 0: 6, 3: 6, 2: 3, 1: 3 },
    2: { 0: 16, 3: 16, 4: 16, 1: 16 },
  });
});

test('naval stores add regional makers and independent major port orders without displacing existing cargo', () => {
  const ordinary = build({ ...sources, catalogue: { ...sources.catalogue, goods: sources.catalogue.goods.filter((g) => !g.supplyRanks) } });
  for (const { id, rank } of sources.towns) {
    for (const role of ['makes', 'wants']) {
      assert.deepEqual(table[id][role].filter((g) => g !== 'powder' && g !== 'shot'), ordinary[id][role], id);
    }
    if (rank > 1) assert.ok(!table[id].wants.some((g) => g === 'powder' || g === 'shot'));
  }
  assert.ok(table['gn-3164603'].makes.includes('shot'));
  assert.ok(table['gn-3164603'].wants.includes('powder'));
  assert.ok(table['gn-3128760'].makes.includes('powder'));
  assert.ok(table['gn-3128760'].wants.includes('shot'));
});
