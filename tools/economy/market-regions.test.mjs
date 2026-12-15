import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, load, regionOf, render } from './market-regions.mjs';

const sources = load();
const table = build(sources);

test('the committed market-regions table is what the generator builds', () => {
  const committed = readFileSync(new URL('../../shared/data/economy/market-regions.json', import.meta.url), 'utf8');
  assert.equal(committed, render(table), 'Run node tools/economy/market-regions.mjs');
});

test('every town has exactly one region and every region makes and trades goods', () => {
  const all = Object.values(table).flatMap((r) => r.ports);
  assert.equal(all.length, sources.towns.length);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(Object.keys(table), sources.events.regions.map((r) => r.id));
  for (const [id, region] of Object.entries(table)) {
    assert.ok(region.ports.length >= 30, id + ' is big enough to matter');
    assert.ok(region.made.includes('grain'), id);
    assert.ok(region.traded.length >= 5, id);
    // Every kind can draw a good in every region, so no kind is silently impossible somewhere.
    for (const kind of sources.events.kinds)
      if (kind.goods !== null && kind.id !== 'shipbuilding')
        assert.ok(region[kind.from].some((g) => kind.goods.includes(g)), id + ' ' + kind.id);
  }
});

test('the two Italian cuts follow the coasts', () => {
  const byName = Object.fromEntries(sources.towns.map((t) => [t.name, t]));
  const region = (name) => regionOf(byName[name], sources.events.assign);
  for (const name of ['Venice', 'Trieste', 'Ancona', 'Bari', 'Otranto']) assert.equal(region(name), 'italian-adriatic', name);
  for (const name of ['Genoa', 'Naples', 'Civitavecchia', 'Cagliari']) assert.equal(region(name), 'tyrrhenian', name);
  for (const name of ['Palermo', 'Valletta']) assert.equal(region(name), 'sicily', name);
});

test('the tuning leaves each window a quiet run long enough for default lines to settle', () => {
  const e = sources.events;
  const window = 48 * e.windowDays;
  assert.ok(window - (e.startWithinTicks - 1) - e.maxDurationTicks >= e.quietTicks);
  assert.ok(e.minDurationTicks >= 2 * e.rampTicks, 'every event reaches full strength');
  // A default line recovers about 5% of its reserve a tick (tier flow / tier reserve): over the
  // quiet run it covers the widest target swing and twice the reserve in stock.
  for (const tier of sources.markets.tiers)
    assert.ok(e.quietTicks * tier.flow >= 2 * tier.reserve, tier.name);
  // The ramp moves the target no faster than default recovery, so an untouched line keeps up.
  const widest = Math.max(...e.kinds.map((k) => Math.abs(k.targetPercent)));
  for (const tier of sources.markets.tiers)
    assert.ok(widest / e.rampTicks <= (100 * tier.flow) / tier.reserve + 0.5, tier.name);
});
