// Bake which goods each Mediterranean settlement trades into shared/data/economy/port-goods.json,
// how many trading merchants call for each listed good a day (`traffic`, which speeds its
// recovery), and how much more a wanting town pays for its distance from the nearest maker
// (`premium`, percent on top of wantBias). Run with `node tools/economy/port-goods.mjs` after editing goods.json,
// coastal-markets.json, the atlas or shipping.json; `--check` fails if the committed table differs.
// PHP (MarketRules) and the browser (atlas/markets.ts) only read the table, so the assignment rules
// live here alone. shipping.json takes each town's export from this table, but the export and
// import never depend on traffic, so the two files do not chase each other.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const data = (path) => new URL('../../shared/data/' + path, import.meta.url);
const read = (path) => JSON.parse(readFileSync(data(path), 'utf8'));

// FNV-1a: a stable per-town, per-good order with no dependency on iteration order.
export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

export function km(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad,
    dLon = (b.lon - a.lon) * rad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(s));
}

const inside = (town, o) =>
  town.lat >= o.lat[0] &&
  town.lat <= o.lat[1] &&
  town.lon >= o.lon[0] &&
  town.lon <= o.lon[1] &&
  (!o.countries || o.countries.includes(town.country));

const DAY_MS = 86400000;

/**
 * Trading-merchant calls per day at each port for each good: departures with the lane's outbound
 * cargo and arrivals with its inbound one, at both ends. One generated slot in four trades
 * (MerchantFleet::generated), and each makes one call at each end per round trip of 2 × trip.
 * The built-in timetable only: admin fleet changes do not change recovery.
 */
export function laneTraffic(shipping) {
  const calls = {};
  for (const lane of shipping.routes) {
    const perDay = (Math.ceil(lane.count / 4) * DAY_MS) / (2 * lane.trip);
    for (const [port, goods] of lane.stops?.map((s, i) => [s.port, [s.goods, lane.stops.at(i - 1).goods]]) ?? [
      [lane.a, [lane.outbound, lane.inbound]],
      [lane.b, [lane.inbound, lane.outbound]],
    ])
      for (const good of goods) (calls[port] ??= {})[good] = (calls[port][good] ?? 0) + perDay;
  }
  return calls;
}

export function build({ towns, markets, catalogue, shipping }) {
  const traffic = laneTraffic(shipping);
  const staples = Object.keys(markets.baseMinor);
  const n = staples.length;
  const byOrder = (key) => (a, b) => hash(key + '|' + a) - hash(key + '|' + b) || (a < b ? -1 : 1);
  const origin = {};
  for (const good of catalogue.goods) origin[good.id] = towns.filter((t) => good.origins.some((o) => inside(t, o)));
  const makesOf = (town) =>
    catalogue.goods
      .filter((g) => origin[g.id].includes(town))
      .map((g) => g.id)
      .sort(byOrder(town.id))
      .slice(0, catalogue.maxMade);
  // The towns that sell each good (maxMade drops some towns of an origin box), else its whole origin.
  const makers = {};
  for (const town of towns) for (const id of makesOf(town)) (makers[id] ??= []).push(town);
  const span = catalogue.wantFarKm - catalogue.wantDistanceKm;
  const rise = catalogue.wantFarBias - catalogue.wantBias;
  // Whole km and integer rounding, so the committed table does not hang on the last float digit.
  const premiumAt = (town, id) => {
    const nearest = Math.round(Math.min(...(makers[id] ?? origin[id]).map((m) => km(m, town))));
    const over = Math.max(0, Math.min(span, nearest - catalogue.wantDistanceKm));
    return Math.floor((2 * rise * over + span) / (2 * span));
  };
  const table = {};
  for (const town of towns) {
    // The staple export and import keep the original formula so merchant routes are unchanged.
    const seed = Number(town.id.slice(3));
    const i = seed % n;
    const j = (i + 1 + (Math.floor(seed / n) % (n - 1))) % n;
    const [exp, imp] = markets.specialties[town.id] ?? [staples[i], staples[j]];
    const keep = new Set([exp, imp, ...catalogue.alwaysStaples]);
    const extra = staples.filter((s) => !keep.has(s)).sort(byOrder(town.id));
    const count = catalogue.staplesByRank[town.rank - 1];
    const listed = new Set([...keep, ...extra.slice(0, Math.max(0, count - keep.size))]);
    const makes = makesOf(town);
    const eligible = catalogue.goods
      .filter(
        (g) =>
          !makes.includes(g.id) &&
          (g.class !== 'luxury' || town.rank <= 2) &&
          origin[g.id].every((o) => km(o, town) >= catalogue.wantDistanceKm),
      );
    const wants = eligible
      .filter((g) => !g.supplyRanks)
      .map((g) => g.id)
      .sort(byOrder(town.id + '/want'))
      .slice(0, catalogue.wantsByRank[town.rank - 1]);
    // Naval supply contracts do not replace a buyer for a pre-existing cargo.
    for (const good of eligible) if (good.supplyRanks?.includes(town.rank)) wants.push(good.id);
    const row = {
      export: exp,
      import: imp,
      staples: staples.filter((s) => listed.has(s)),
      makes: catalogue.goods.map((g) => g.id).filter((id) => makes.includes(id)),
      wants: catalogue.goods.map((g) => g.id).filter((id) => wants.includes(id)),
    };
    // Only listed lines: a lane good the town does not trade moves no stock here.
    const calls = Object.fromEntries(
      [...row.staples, ...row.makes, ...row.wants]
        .map((id) => [id, Math.round(traffic[town.id]?.[id] ?? 0)])
        .filter(([, n]) => n > 0),
    );
    const premium = Object.fromEntries(row.wants.map((id) => [id, premiumAt(town, id)]).filter(([, p]) => p > 0));
    table[town.id] = {
      ...row,
      ...(Object.keys(calls).length ? { traffic: calls } : {}),
      ...(Object.keys(premium).length ? { premium } : {}),
    };
  }
  return table;
}

// Match each departure to the next arrival, including the last leg home.
// Index by Shipping::streams route and call kind so local reads need no remote market.
export function manifest(table, { shipping, markets }) {
  const cargo = {};
  const role = (row, id) => {
    if (row.export === id || row.makes.includes(id)) return -1;
    if (row.import === id || row.wants.includes(id)) return 1;
    return row.staples.includes(id) ? 0 : undefined;
  };
  for (const [route, lane] of shipping.routes.entries()) {
    if (lane.tier !== 'trunk' && lane.tier !== 'regional') continue;
    const stops = lane.stops ?? [{ port: lane.a, goods: lane.outbound }, { port: lane.b, goods: lane.inbound }];
    for (const [i, { port, goods }] of stops.entries()) {
      const next = (i + 1) % stops.length;
      const from = role(table[port], goods);
      const to = role(table[stops[next].port], goods);
      if (from === undefined || to === undefined || from >= to) continue;
      const units = markets.freight[lane.tier] * (to - from === 2 ? markets.freight.directMultiplier : 1);
      const calls = (cargo[route] ??= {});
      calls[2 * i] = calls[2 * next + 1] = units;
    }
  }
  return cargo;
}

export function render(table, sources = load()) {
  const lines = Object.entries(table).map(([id, row]) => '    ' + JSON.stringify(id) + ': ' + JSON.stringify(row));
  return (
    '{\n  "version": 1,\n  "note": "Generated by tools/economy/port-goods.mjs from goods.json, coastal-markets.json, the atlas and shipping.json. traffic: trading-merchant calls a day per listed good. premium: percent a wanting town pays on top of wantBias for its distance from the nearest maker. Do not edit by hand.",\n  "freight": ' + JSON.stringify(manifest(table, sources)) + ',\n  "towns": {\n' +
    lines.join(',\n') +
    '\n  }\n}\n'
  );
}

export function load() {
  return {
    towns: read('world/mediterranean/atlas.json').towns,
    markets: read('economy/coastal-markets.json'),
    catalogue: read('economy/goods.json'),
    shipping: read('world/mediterranean/shipping.json'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sources = load();
  const table = build(sources);
  const text = render(table);
  const target = data('economy/port-goods.json');
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== text) throw Error('Regenerate shared/data/economy/port-goods.json');
  } else writeFileSync(target, text);
  const tally = {};
  for (const row of Object.values(table)) {
    for (const id of row.makes) (tally[id] ??= { makes: 0, wants: 0 }).makes++;
    for (const id of row.wants) (tally[id] ??= { makes: 0, wants: 0 }).wants++;
  }
  console.table(tally);
}
