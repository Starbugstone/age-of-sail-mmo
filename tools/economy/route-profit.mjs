// Re-measure route profitability and wanted-line saturation (docs/economy.md#route-profitability-tuning-defaults).
// Run with `node tools/economy/route-profit.mjs`. It mirrors MarketRules::lines and ::quote from the shared
// tables and prints the two Markdown tables, comparing the old flat half-hour price and tier-flow recovery
// ("before") with live order pricing and line-scaled recovery ("after"). Before travel costs; tuning only.
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL('../../shared/data/' + path, import.meta.url), 'utf8'));
const rules = read('economy/coastal-markets.json');
const catalogue = read('economy/goods.json');
const ports = read('economy/port-goods.json').towns;
const staples = read('economy/commodities.json').commodities;
const atlas = new Map(read('world/mediterranean/atlas.json').towns.map((t) => [t.id, t]));
const regional = new Map(catalogue.goods.map((g) => [g.id, g]));
const mass = new Map([...staples, ...catalogue.goods].map((c) => [c.id, c.unitMassKg]));
const kind = new Map([...staples.map((c) => [c.id, 'staple']), ...catalogue.goods.map((g) => [g.id, g.class])]);
const order = [...Object.keys(rules.baseMinor), ...regional.keys()];
const HOLD_KG = read('ships/hero-merchant.json').cargoCapacityKg;
const div = (a, b) => (a - (a % b)) / b; // integer division toward zero, like intdiv
const ceilDiv = (a, b) => div(a + b - 1, b); // non-negative a, like intdiv($a + $b - 1, $b)

function lines(port, scaled) {
  const seed = Number(port.slice(3)),
    trade = ports[port],
    tier = rules.tiers[atlas.get(port).rank - 1];
  const listed = new Set([...trade.staples, ...trade.makes, ...trade.wants]);
  const out = {};
  order.forEach((id, index) => {
    if (!listed.has(id)) return;
    const good = regional.get(id),
      code = div(seed, 13) + index * 37;
    const bias =
      id === trade.export
        ? -22
        : id === trade.import
          ? 25
          : trade.makes.includes(id)
            ? -catalogue.produceBias
            : trade.wants.includes(id)
              ? catalogue.wantBias
              : 0;
    const reserve = good ? Math.max(4, div(tier.reserve * good.reservePercent, 100)) : tier.reserve;
    const target = Math.max(2, div(reserve * (100 - bias + (code % 15) - 7), 100));
    const value = div((good?.baseMinor ?? rules.baseMinor[id]) * (100 + bias + (code % 11) - 5), 100);
    const flow = scaled ? Math.max(1, ceilDiv(tier.flow * target, tier.reserve)) : tier.flow;
    out[id] = { target, value, flow, swing: tier.swing };
  });
  return out;
}
const spread = (buy) => 100 + (buy ? rules.spread : -rules.spread);
function series(l, lo, hi, buy) {
  const n = hi - lo + 1;
  const slots = n * (200 * l.target + l.swing * (2 * l.target + 1)) - l.swing * n * (lo + hi);
  const scaled = l.value * slots * spread(buy),
    den = 20000 * l.target;
  return buy ? ceilDiv(scaled, den) : div(scaled, den);
}
const flat = (l, buy) => (buy ? ceilDiv : div)(l.value * spread(buy), 100);
const recover = (l, units) => units + Math.sign(l.target - units) * Math.min(Math.abs(l.target - units), l.flow);

function bestTrip(a, b, id, purse, live) {
  const cap = Math.min(a.target, b.target, div(HOLD_KG, mass.get(id)));
  if (!live) {
    const n = Math.min(div(purse, flat(a, true)), cap);
    return { n, profit: n * (flat(b, false) - flat(a, true)), cost: n * flat(a, true) };
  }
  let best = { n: 0, profit: 0, cost: 0 };
  for (let n = 1; n <= cap; n++) {
    const cost = series(a, a.target - n + 1, a.target, true);
    if (cost > purse) break;
    const profit = series(b, b.target + 1, b.target + n, false) - cost;
    if (profit > best.profit) best = { n, profit, cost };
  }
  return best;
}
// Sell into a wanted line every half-hour for a day while the next unit fetches the balanced price less half the swing.
function absorbedPerDay(l) {
  const floor = series(l, l.target + 1, l.target + 1, false) * (1 - l.swing / 200);
  let stock = l.target,
    sold = 0;
  for (let tick = 0; tick < 48; tick++) {
    while (stock < 2 * l.target && series(l, stock + 1, stock + 1, false) >= floor) (stock++, sold++);
    stock = recover(l, stock);
  }
  return sold;
}

const before = Object.fromEntries(Object.keys(ports).map((p) => [p, lines(p, false)]));
const after = Object.fromEntries(Object.keys(ports).map((p) => [p, lines(p, true)]));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const silver = (soldi) => Math.round(soldi / 100).toLocaleString('en');
const big = (p) => atlas.get(p).rank <= 2;
console.log('| Good class | Purse (silver) | Before: units · profit (silver) · margin | After: units · profit (silver) · margin |');
console.log('| --- | ---: | --- | --- |');
for (const cls of ['staple', 'speciality', 'luxury'])
  for (const purse of [30000, 300000]) {
    const rows = { before: [], after: [] };
    for (const id of order.filter((g) => kind.get(g) === cls)) {
      const makers = Object.keys(ports).filter((p) => big(p) && (ports[p].makes.includes(id) || ports[p].export === id));
      const buyers = Object.keys(ports).filter((p) => big(p) && (ports[p].wants.includes(id) || ports[p].import === id));
      if (!makers.length || !buyers.length) continue;
      const by = (f) => (x, y) => f(x) - f(y) || (x < y ? -1 : 1);
      const a = makers.sort(by((p) => flat(before[p][id], true)))[0];
      const b = buyers.sort(by((p) => -flat(before[p][id], false)))[0];
      for (const [live, table] of [
        [false, before],
        [true, after],
      ])
        rows[live ? 'after' : 'before'].push(bestTrip(table[a][id], table[b][id], id, purse, live));
    }
    const cell = (r) =>
      `${Math.round(median(r.map((x) => x.n)))} · ${silver(median(r.map((x) => x.profit)))} · ${Math.round(100 * median(r.map((x) => (x.cost ? x.profit / x.cost : 0))))}%`;
    const name = cls[0].toUpperCase() + cls.slice(1);
    console.log(`| ${name} | ${(purse / 100).toLocaleString('en')} | ${cell(rows.before)} | ${cell(rows.after)} |`);
  }
console.log('\n| Wanted line | Tier | Target | Recovery per half-hour, before → after | Units absorbed a day, before → after |');
console.log('| --- | --- | ---: | --- | --- |');
const seen = new Set();
for (const p of Object.keys(ports).sort((x, y) => atlas.get(x).rank - atlas.get(y).rank || (x < y ? -1 : 1)))
  for (const id of ports[p].wants) {
    const key = atlas.get(p).rank + kind.get(id);
    if (seen.has(key)) continue;
    seen.add(key);
    const [o, n] = [before[p][id], after[p][id]];
    const tier = rules.tiers[atlas.get(p).rank - 1].name;
    console.log(
      `| ${regional.get(id).name} at ${atlas.get(p).name} | ${tier} | ${n.target} | ${o.flow} → ${n.flow} | ${absorbedPerDay(o).toLocaleString('en')} → ${absorbedPerDay(n).toLocaleString('en')} |`,
    );
  }
