import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, km, load, render } from './port-goods.mjs';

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
