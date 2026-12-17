// Re-measure route profitability and wanted-line saturation (docs/economy.md#route-profitability-tuning-defaults).
// Run with `node tools/economy/route-profit.mjs`. It mirrors MarketRules::lines and ::quote from the shared
// tables and prints three Markdown tables: the old flat half-hour price and tier-flow recovery ("before")
// against live order pricing and line-scaled recovery ("after"), then a week of captains running each
// route at low and high player counts with and without NPC merchant supply (issue #30). It also mirrors
// MerchantSupply and checks itself against merchant-parity.json first. Before travel costs; tuning only.
import { readFileSync } from "node:fs";

const read = (path) =>
  JSON.parse(
    readFileSync(new URL("../../shared/data/" + path, import.meta.url), "utf8"),
  );
const rules = read("economy/coastal-markets.json");
const catalogue = read("economy/goods.json");
const ports = read("economy/port-goods.json").towns;
const staples = read("economy/commodities.json").commodities;
const atlas = new Map(
  read("world/mediterranean/atlas.json").towns.map((t) => [t.id, t]),
);
const regional = new Map(catalogue.goods.map((g) => [g.id, g]));
const mass = new Map(
  [...staples, ...catalogue.goods].map((c) => [c.id, c.unitMassKg]),
);
const kind = new Map([
  ...staples.map((c) => [c.id, "staple"]),
  ...catalogue.goods.map((g) => [g.id, g.class]),
]);
const order = [...Object.keys(rules.baseMinor), ...regional.keys()];
const HOLD_KG = read("ships/hero-merchant.json").cargoCapacityKg;
const div = (a, b) => (a - (a % b)) / b; // integer division toward zero, like intdiv
const ceilDiv = (a, b) => div(a + b - 1, b); // non-negative a, like intdiv($a + $b - 1, $b)

// mode: 'tier' (flat tier flow), 'scaled' (#26: flow scaled to the line) or 'traffic' (#30: and to its merchant calls).
function lines(port, mode) {
  const seed = Number(port.slice(3)),
    trade = ports[port],
    tier = rules.tiers[atlas.get(port).rank - 1];
  const listed = new Set([...trade.staples, ...trade.makes, ...trade.wants]);
  const out = {};
  order.forEach((id, index) => {
    if (!listed.has(id)) return;
    const good = regional.get(id),
      code = div(seed, 13) + index * 37;
    const made = trade.makes.includes(id);
    const bias =
      id === trade.export
        ? -22
        : id === trade.import
          ? 25
          : made
            ? -catalogue.produceBias
            : trade.wants.includes(id)
              ? catalogue.wantBias
              : 0;
    const reserve = good
      ? Math.max(4, div(tier.reserve * good.reservePercent, 100)) *
        (made ? (good.makerReserve ?? 1) : 1)
      : tier.reserve;
    const premium = trade.premium?.[id] ?? 0;
    const target = Math.max(
      2,
      div(reserve * (100 - bias + (code % 15) - 7), 100),
    );
    const hub = atlas.get(port).rank === 1;
    const extra = hub ? Math.sign(bias) * rules.hub.extraBias : 0;
    const swing = hub ? (bias ? rules.hub.tradeSwing : rules.hub.ordinarySwing) : tier.swing;
    const value = div(
      (good?.baseMinor ?? rules.baseMinor[id]) *
        (100 + bias + extra + premium + (code % 11) - 5),
      100,
    );
    const busy = rules.merchants.recoveryCallsPerDay;
    const calls = mode === "traffic" ? (trade.traffic?.[id] ?? 0) : 0;
    const flow =
      mode === "tier"
        ? tier.flow
        : Math.max(
            1,
            ceilDiv(tier.flow * target * (busy + calls), tier.reserve * busy),
          );
    out[id] = {
      target,
      value,
      flow,
      swing: Math.min(swing, rules.stepCapPercent * target),
    };
  });
  return out;
}
const spread = (buy) => 100 + (buy ? rules.spread : -rules.spread);
function series(l, lo, hi, buy) {
  const n = hi - lo + 1;
  const slots =
    n * (200 * l.target + l.swing * (2 * l.target + 1)) -
    l.swing * n * (lo + hi);
  const scaled = l.value * slots * spread(buy),
    den = 20000 * l.target;
  return buy ? ceilDiv(scaled, den) : div(scaled, den);
}
const flat = (l, buy) => (buy ? ceilDiv : div)(l.value * spread(buy), 100);
const recover = (l, units) =>
  units +
  Math.sign(l.target - units) * Math.min(Math.abs(l.target - units), l.flow);

function bestTrip(a, b, id, purse, live) {
  const cap = Math.min(a.target, b.target, div(HOLD_KG, mass.get(id)));
  if (!live) {
    const n = Math.min(div(purse, flat(a, true)), cap);
    return {
      n,
      profit: n * (flat(b, false) - flat(a, true)),
      cost: n * flat(a, true),
    };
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
  const floor =
    series(l, l.target + 1, l.target + 1, false) * (1 - l.swing / 200);
  let stock = l.target,
    sold = 0;
  for (let tick = 0; tick < 48; tick++) {
    while (
      stock < 2 * l.target &&
      series(l, stock + 1, stock + 1, false) >= floor
    )
      (stock++, sold++);
    stock = recover(l, stock);
  }
  return sold;
}

const before = Object.fromEntries(
  Object.keys(ports).map((p) => [p, lines(p, "tier")]),
);
const after = Object.fromEntries(
  Object.keys(ports).map((p) => [p, lines(p, "scaled")]),
);
const supplied = Object.fromEntries(
  Object.keys(ports).map((p) => [p, lines(p, "traffic")]),
);
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2
    ? s[(s.length - 1) / 2]
    : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const silver = (soldi) => Math.round(soldi / 100).toLocaleString("en");
const big = (p) => atlas.get(p).rank <= 2;
// The cheapest maker or exporter and the dearest buyer or importer of a good, by posted price.
function bestPair(id, makers, buyers) {
  const by = (f) => (x, y) => f(x) - f(y) || (x < y ? -1 : 1);
  return [
    makers.sort(by((p) => flat(before[p][id], true)))[0],
    buyers.sort(by((p) => -flat(before[p][id], false)))[0],
  ];
}
console.log(
  "| Good class | Purse (silver) | Before: units · profit (silver) · margin | After: units · profit (silver) · margin |",
);
console.log("| --- | ---: | --- | --- |");
for (const cls of ["staple", "speciality", "luxury"])
  for (const purse of [30000, 300000]) {
    const rows = { before: [], after: [] };
    for (const id of order.filter((g) => kind.get(g) === cls)) {
      const makers = Object.keys(ports).filter(
        (p) =>
          big(p) && (ports[p].makes.includes(id) || ports[p].export === id),
      );
      const buyers = Object.keys(ports).filter(
        (p) =>
          big(p) && (ports[p].wants.includes(id) || ports[p].import === id),
      );
      if (!makers.length || !buyers.length) continue;
      const [a, b] = bestPair(id, makers, buyers);
      for (const [live, table] of [
        [false, before],
        [true, after],
      ])
        rows[live ? "after" : "before"].push(
          bestTrip(table[a][id], table[b][id], id, purse, live),
        );
    }
    const cell = (r) =>
      `${Math.round(median(r.map((x) => x.n)))} · ${silver(median(r.map((x) => x.profit)))} · ${Math.round(100 * median(r.map((x) => (x.cost ? x.profit / x.cost : 0))))}%`;
    const name = cls[0].toUpperCase() + cls.slice(1);
    console.log(
      `| ${name} | ${(purse / 100).toLocaleString("en")} | ${cell(rows.before)} | ${cell(rows.after)} |`,
    );
  }
console.log(
  "\n| Wanted line | Tier | Target | Recovery per half-hour, before → after | Units absorbed a day, before → after |",
);
console.log("| --- | --- | ---: | --- | --- |");
const seen = new Set();
for (const p of Object.keys(ports).sort(
  (x, y) => atlas.get(x).rank - atlas.get(y).rank || (x < y ? -1 : 1),
))
  for (const id of ports[p].wants) {
    const key = atlas.get(p).rank + kind.get(id);
    if (seen.has(key)) continue;
    seen.add(key);
    const [o, n] = [before[p][id], after[p][id]];
    const tier = rules.tiers[atlas.get(p).rank - 1].name;
    console.log(
      `| ${regional.get(id).name} at ${atlas.get(p).name} | ${tier} | ${n.target} | ${o.flow} → ${n.flow} | ${absorbedPerDay(o).toLocaleString("en")} → ${absorbedPerDay(n).toLocaleString("en")} |`,
    );
  }

// ---- A week of captains on each route, with and without NPC merchant supply (issue #30) ----------
// Mirror MerchantSupply and atlas/merchantSupply.ts for the built-in timetable.
const shipping = read("world/mediterranean/shipping.json");
const TICK_MS = rules.tickSeconds * 1000;
const WINDOW_MS = rules.merchants.windowSeconds * 1000;
const lot = (target) =>
  Math.max(1, div(target * rules.merchants.lotPercent + 50, 100));
function fnv(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}
const streamCache = new Map();
function streamsAt(port) {
  if (streamCache.has(port)) return streamCache.get(port);
  const out = {};
  for (const route of shipping.calls[port] ?? []) {
    const lane = shipping.routes[route];
    for (let slot = 0; slot < lane.count; slot += 4) {
      const ship = route * 128 + slot + 1,
        phase = Math.floor((2 * lane.trip * slot) / lane.count) + route * 7919;
      for (const [at, good, k, offset, sign] of lane.stops?.flatMap((s, i) => [
        [s.port, s.goods, 2 * i, phase - s.departMs, -1],
        [s.port, lane.stops.at(i - 1).goods, 2 * i + 1, phase - s.departMs + s.dwellMs, 1],
      ]) ?? [
        [lane.a, lane.outbound, 0, phase, -1],
        [lane.a, lane.inbound, 1, phase + 25000, 1],
        [lane.b, lane.inbound, 2, phase - lane.trip, -1],
        [lane.b, lane.outbound, 3, phase - lane.trip + 25000, 1],
      ])
        if (at === port)
          (out[good] ??= []).push([
            ship,
            k,
            offset,
            2 * lane.trip,
            sign,
            route,
          ]);
    }
  }
  streamCache.set(port, out);
  return out;
}
const manifest = read("economy/port-goods.json").freight;
const peak = rules.freight.peakHours * 3600000;
const duration = rules.freight.durationHours * 3600000;
function merchantUnits(streams, target, now, includeFreight = true) {
  const size = lot(target);
  let freight = 0;
  let sum = 0;
  const expected = new Map();
  for (const [ship, k, offset, cycle, sign, route] of streams) {
    const units = manifest[route]?.[k];
    if (units) {
      if (!includeFreight) continue;
      for (let age = (now + offset) % cycle; age < duration; age += cycle) {
        const [n, d] = age < peak ? [age, peak] : [duration - age, duration - peak];
        freight += sign * div(units * n + div(d, 2), d);
      }
      continue;
    }
    for (
      let c = Math.floor((now - WINDOW_MS + offset) / cycle) + 1,
        last = Math.floor((now + offset) / cycle);
      c <= last;
      c++
    )
      sum += sign * (fnv(`${ship}/${k}/${c}`) % (size + 1));
    expected.set(route, [
      (expected.get(route)?.[0] ?? 0) + sign * WINDOW_MS * size,
      cycle,
    ]);
  }
  let mean = 0;
  for (const [num, cycle] of expected.values())
    mean +=
      Math.sign(num) *
      Math.floor((2 * Math.abs(num) + 2 * cycle) / (4 * cycle));
  const cap = div(target * rules.freight.capPercent, 100);
  return sum - mean + Math.max(-cap, Math.min(cap, freight));
}
for (const [port, good, target, now, units] of read(
  "economy/merchant-parity.json",
).vectors)
  if (merchantUnits(streamsAt(port)[good] ?? [], target, now) !== units)
    throw Error(`merchant-parity drift at ${port} ${good}`);

// One line as PortMarket::project keeps it: the stored stock, its tick and the merchant units inside it.
function quay(port, id, line, merchants) {
  const streams = merchants ? (streamsAt(port)[id] ?? []) : [];
  const m = (t) =>
    merchants ? merchantUnits(streams, line.target, t) : 0;
  let row = { units: line.target, tick: 0, merchant: 0 };
  const stock = (t) => {
    const ticks = Math.floor(t / TICK_MS) - row.tick;
    const balance = row.units - row.merchant;
    const units =
      balance +
      Math.sign(line.target - balance) *
        Math.min(Math.abs(line.target - balance), ticks * line.flow);
    return Math.max(0, Math.min(2 * line.target, units + m(t)));
  };
  return {
    line,
    stock,
    move(t, delta) {
      row = {
        units: stock(t) + delta,
        tick: Math.floor(t / TICK_MS),
        merchant: m(t),
      };
    },
  };
}
const START = Date.UTC(2026, 11, 15, 12, 0, 0);
const DAYS = 7;
const KNOTS_MS = 3; // a laden brig at about 6 knots, straight line
const km = (a, b) =>
  Math.hypot(
    atlas.get(a).pos.x - atlas.get(b).pos.x,
    atlas.get(a).pos.z - atlas.get(b).pos.z,
  ) / 1000;
// The routes the game suggests (the board's standing trade links): every major or regional maker or
// exporter of a good to its nearest major or regional buyer or importer.
function links(cls) {
  const out = [];
  for (const id of order.filter((g) => kind.get(g) === cls)) {
    const big2 = Object.keys(ports).filter(big);
    const buyers = big2.filter(
      (p) => ports[p].wants.includes(id) || ports[p].import === id,
    );
    for (const a of big2.filter(
      (p) => ports[p].makes.includes(id) || ports[p].export === id,
    )) {
      const b = buyers
        .filter((q) => q !== a)
        .sort((x, y) => km(a, x) - km(a, y) || (x < y ? -1 : 1))[0];
      if (b) out.push([id, a, b]);
    }
  }
  return out;
}
/** Largest n in [0, hi] for which ok(n) holds, given ok holds up to some point and fails after. */
function largest(hi, ok) {
  let lo = 0;
  while (lo < hi) {
    const m = Math.ceil((lo + hi) / 2);
    if (ok(m)) lo = m;
    else hi = m - 1;
  }
  return lo;
}
// Captains leave the maker every 24/P hours with the purse. Each buys while the next unit still
// resells dearer at the buyer's public price, counting the cargo already bound there (the
// expected-arrivals hint makes the race visible), and sells on arrival at the price it finds.
function week(id, a, b, perDay, purse, table, merchants) {
  const from = quay(a, id, table[a][id], merchants),
    to = quay(b, id, table[b][id], merchants);
  const travel = Math.round((km(a, b) * 1000) / KNOTS_MS) * 1000;
  const events = [];
  for (let i = 0; i < DAYS * perDay; i++)
    events.push({
      t: START + Math.round((i * 86400000) / perDay),
      kind: "buy",
    });
  const trips = [];
  const cap = div(HOLD_KG, mass.get(id));
  let bound = 0;
  while (events.length) {
    events.sort((x, y) => x.t - y.t || (x.kind === "sell" ? -1 : 1));
    const e = events.shift();
    if (e.kind === "buy") {
      const s = from.stock(e.t),
        sb = Math.min(2 * to.line.target, to.stock(e.t) + bound);
      const room = Math.min(cap, s, 2 * to.line.target - sb);
      const unitBuy = (n) => series(from.line, s - n + 1, s - n + 1, true),
        unitSell = (n) => series(to.line, sb + n, sb + n, false);
      const n = largest(
        room,
        (k) =>
          k === 0 ||
          (unitSell(k) > unitBuy(k) &&
            series(from.line, s - k + 1, s, true) <= purse),
      );
      const cost = n ? series(from.line, s - n + 1, s, true) : 0;
      if (n) from.move(e.t, -n);
      bound += n;
      events.push({ t: e.t + travel, kind: "sell", n, cost });
    } else {
      bound -= e.n;
      if (!e.n) continue;
      const sb = to.stock(e.t);
      const n = Math.min(e.n, 2 * to.line.target - sb);
      const earned = n ? series(to.line, sb + 1, sb + n, false) : 0;
      if (n) to.move(e.t, n);
      trips.push(earned - e.cost);
    }
  }
  const total = trips.reduce((x, y) => x + y, 0);
  return {
    trip: trips.length ? total / trips.length : 0,
    day: total / DAYS,
    laden: trips.length / (DAYS * perDay),
  };
}
console.log(
  "\n| Good class (routes) | Captains a day per route | Before #30: per laden trip · route a day (silver) · trips laden | After #30: per laden trip · route a day (silver) · trips laden |",
);
console.log("| --- | ---: | --- | --- |");
for (const cls of ["staple", "speciality", "luxury"]) {
  const routes = links(cls);
  for (const perDay of [1, 4, 16]) {
    const rows = { before: [], after: [] };
    for (const [id, a, b] of routes) {
      rows.before.push(week(id, a, b, perDay, 300000, after, false));
      rows.after.push(week(id, a, b, perDay, 300000, supplied, true));
    }
    const name = cls[0].toUpperCase() + cls.slice(1);
    const cell = (r) =>
      `${silver(median(r.map((x) => x.trip)))} · ${silver(median(r.map((x) => x.day)))} · ${Math.round(100 * median(r.map((x) => x.laden)))}%`;
    console.log(
      `| ${name} (${routes.length}) | ${perDay} | ${cell(rows.before)} | ${cell(rows.after)} |`,
    );
  }
}
// With no player at all: how far each lane-served line's posted mid price moves over a day,
// sampled at the half-hour like a history chart. Before #30 every such line sat at its default.
console.log(
  "\n| Market | Lines a lane serves | Day range of the posted price, median (90th percentile) |",
);
console.log("| --- | ---: | --- |");
for (let rank = 1; rank <= 4; rank++) {
  const ranges = [];
  for (const port of Object.keys(ports).filter(
    (p) => atlas.get(p).rank === rank,
  ))
    for (const [id, line] of Object.entries(supplied[port])) {
      if (!streamsAt(port)[id]) continue;
      const q = quay(port, id, line, true);
      const mids = [];
      for (let i = 0; i < 48; i++) {
        const stock = q.stock(START + i * TICK_MS);
        mids.push(
          (series(line, stock, stock, true) +
            series(line, stock + 1, stock + 1, false)) /
            2,
        );
      }
      ranges.push(
        (Math.max(...mids) - Math.min(...mids)) /
          ((series(line, line.target, line.target, true) +
            series(line, line.target + 1, line.target + 1, false)) /
            2),
      );
    }
  ranges.sort((x, y) => x - y);
  const pct = (f) =>
    (100 * ranges[Math.floor(f * (ranges.length - 1))]).toFixed(1) + "%";
  console.log(
    `| ${rules.tiers[rank - 1].name} | ${ranges.length} | ${pct(0.5)} (${pct(0.9)}) |`,
  );
}

// Track M. Compare the dumped line with an untouched twin at the same instant.
console.log("\n| Port | Good | Median buy / sell | Mean freight units | Sell range | Dump units | Bid before → after | Hours to recover |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- |");
for (const [port, id, trial] of [
  ["gn-361058", "grain"],
  ["gn-745044", "grain"],
  ["gn-3164603", "grain"],
  ["gn-3181402", "grain"],
  ["gn-3190941", "fresh-fish"],
  ["gn-261604", "fresh-fish", true],
]) {
  const line = supplied[port][id];
  const control = quay(port, id, line, true);
  const player = quay(port, id, line, true);
  // Design-only stress test. All three stores start empty. Substitutes
  // remain exhausted as consumption takes incoming supplies.
  const stock = (q, t) => trial ? Math.max(0, q.stock(t) - control.stock(t)) : q.stock(t);
  const bid = (s) => {
    const { shortPercent, maxPremium } = rules.foodTrial;
    const threshold = line.target * shortPercent;
    const premium = trial ? div(maxPremium * Math.max(0, threshold - 100 * s), threshold) : 0;
    return series({ ...line, value: div(line.value * (100 + premium), 100) }, s + 1, s + 1, false);
  };
  const buys = [], sells = [];
  let net = 0;
  for (let i = 0; i < 14 * 48; i++) {
    const now = START + i * TICK_MS;
    const s = stock(control, now);
    net += s - line.target - merchantUnits(streamsAt(port)[id] ?? [], line.target, now, false);
    if (s) buys.push(series(line, s, s, true));
    sells.push(bid(s));
  }
  const initial = stock(control, START);
  const dump = Math.min(div(line.target * 3, 4), 2 * line.target - control.stock(START));
  player.move(START, dump);
  let ticks = 0;
  while (stock(player, START + ticks * TICK_MS) !== stock(control, START + ticks * TICK_MS)) {
    if (++ticks > 96) throw Error("No recovery");
  }
  console.log(`| ${atlas.get(port).name} | ${id} | ${buys.length ? median(buys) : "—"} / ${median(sells)} | ${trial ? "—" : (net / sells.length).toFixed(1)} | ${Math.min(...sells)}–${Math.max(...sells)} | ${dump} | ${bid(initial)} → ${bid(stock(player, START))} | ${ticks / 2} |`);
}
