// Where a commission may send a ship from each port with a board (docs/commissions.md#offers).
// Run with `node tools/economy/commission-seaways.mjs` (frontend dependencies installed) after a change
// of the coast, the atlas or the places of note. Every length is a passage the game's own pilot plots
// round the real shoreline, so no offer leads overland. Do not edit seaways.json by hand.
import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { loadSchedule } from "../wildlife/load-schedule.mjs";

const SHARDS = 4;
const DETOUR = 1.5;
const shared = (path) => new URL("../../shared/data/" + path, import.meta.url);
const json = (path) => JSON.parse(readFileSync(shared(path), "utf8"));
const { boardRank, spans, near } = json("captain/callings/rules.json");
const towns = json("world/mediterranean/atlas.json").towns;
const ports = towns.map((t) => ({
  id: t.id,
  rank: t.rank,
  at: t.approach,
  quay: {
    x: (t.landing.x + t.approach.x) / 2,
    z: (t.landing.z + t.approach.z) / 2,
  },
}));
const places = json("world/mediterranean/points-of-interest.json").places.map(
  (p) => ({ id: p.id, rank: 0, at: p.approach, pos: p.pos }),
);
const nodes = [...ports, ...places];
/** A ship moors this close to a quay. */
const DOCK_M = 475;

/** One process's share of the ports. Which other ports it holds changes nothing in a row. */
async function shard(number) {
  const src = "/apps/ocean-lab/src/atlas/";
  const { Coast, distance } = await loadSchedule(src + "geography.ts");
  const { Fairways } = await loadSchedule(src + "navigation.ts");
  const { emptyCompany, handsOf, placesPercent } = await loadSchedule(
    src + "company/companyRules.ts",
  );
  // The furthest a place can be logged, with the best officer and traits. What can be seen from the quay is no voyage.
  const sharpest = [0, 1].flatMap((fork) => {
    const crew = {
      crew: ["cartographer"],
      forks: { cartographer: fork },
      traits: ["far-sight", "night-eyes"],
    };
    const hands = handsOf({ ...emptyCompany, ...crew }, 0);
    return [placesPercent(hands, false), placesPercent(hands, true)];
  });
  const seenM =
    (json("captain/log.json").sight.placeM * Math.max(...sharpest)) / 100 +
    DOCK_M;
  const { scheduleHash } = await loadSchedule(
    "/packages/contracts/src/index.ts",
  );
  const ints = (path) => {
    const bytes = gunzipSync(readFileSync(shared(path)));
    return new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  };
  const coast = new Coast(ints("world/mediterranean/shore.bin"));
  const lanes = new Fairways(ints("world/mediterranean/lanes.bin"));

  /**
   * Kilometres the pilot sails between two of them, or null where it finds no way. Off some coasts
   * its lanes swing far out where a captain at the helm sails straight on, so a detour is not counted.
   */
  function seaKm(a, b) {
    const { stops } = lanes.plan(coast, a.at, b.at);
    if (!stops) return null;
    let from = a.at;
    let metres = 0;
    for (const stop of stops) {
      metres += distance(from, stop);
      from = stop;
    }
    const straight = distance(a.at, b.at);
    return Math.round(Math.min(metres, DETOUR * straight) / 1000);
  }
  /** Up to `count` of them whose passage falls in the band, in an order that differs from port to port. */
  function within(from, all, [least, most], count) {
    const found = [];
    const candidates = all
      .filter((n) => {
        const km = distance(n.at, from.at) / 1000;
        return n !== from && km <= most && km * DETOUR >= least;
      })
      .map((n) => ({ n, order: scheduleHash(from.id + "/" + n.id) }))
      .sort((a, b) => a.order - b.order);
    for (const { n } of candidates) {
      if (found.length === count) break;
      const km = seaKm(from, n);
      if (km !== null && km >= least && km <= most) found.push([n.id, km]);
    }
    return found;
  }
  const rows = {};
  nodes.forEach((from, i) => {
    if (i % SHARDS !== number) return;
    const row = { near: within(from, ports, near.km, 3) };
    if (from.rank && from.rank <= boardRank)
      for (const { id, km, rank } of spans)
        row[id] = [
          ...within(
            from,
            ports.filter((p) => p.rank <= rank),
            km,
            4,
          ),
          ...within(
            from,
            places.filter((p) => distance(p.pos, from.quay) > seenM),
            km,
            2,
          ),
        ];
    rows[from.id] = row;
  });
  return rows;
}

if (process.argv[2]) {
  process.stdout.write(
    JSON.stringify(await shard(Number(process.argv[2]) - 1)),
  );
} else {
  const run = promisify(execFile);
  const parts = await Promise.all(
    Array.from({ length: SHARDS }, (_, i) =>
      run(process.execPath, [fileURLToPath(import.meta.url), String(i + 1)], {
        maxBuffer: 1 << 26,
      }),
    ),
  );
  const rows = Object.assign({}, ...parts.map((p) => JSON.parse(p.stdout)));
  const boards = nodes.filter((n) => n.rank && n.rank <= boardRank);
  const offered = new Set(
    boards.flatMap((b) =>
      spans.flatMap((s) => rows[b.id][s.id].map(([id]) => id)),
    ),
  );
  const kept = nodes.filter((n) => boards.includes(n) || offered.has(n.id));
  const named = new Set([
    ...kept.map((n) => n.id),
    ...kept.flatMap((n) => rows[n.id].near.map(([id]) => id)),
  ]);
  const ids = nodes.filter((n) => named.has(n.id)).map((n) => n.id);
  const number = new Map(ids.map((id, i) => [id, i]));
  const line = ({ id }) =>
    `    ${JSON.stringify(id)}: ` +
    JSON.stringify(rows[id], (_, v) =>
      Array.isArray(v) && typeof v[0] === "string"
        ? [number.get(v[0]), v[1]]
        : v,
    );
  writeFileSync(
    shared("captain/callings/seaways.json"),
    `{\n  "note": "Generated by tools/economy/commission-seaways.mjs. Places by their number in nodes, with the kilometres a ship sails to them. Do not edit by hand.",\n  "nodes": ${JSON.stringify(ids)},\n  "from": {\n${kept.map(line).join(",\n")}\n  }\n}\n`,
  );
}
