// Run from frontend after regenerating the Mediterranean atlas and fairways.
import { assignPatrols } from "./patrols.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
const resolveFromFrontend = createRequire(
  new URL("../../../frontend/package.json", import.meta.url),
);
const { createServer } = await import(resolveFromFrontend.resolve("vite"));
const root = "../shared/data/world/mediterranean/";
const vite = await createServer({
  root: "apps/ocean-lab",
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { Coast, ports, distance, inChart } = await vite.ssrLoadModule(
    "/src/atlas/geography.ts",
  );
  const { Fairways } = await vite.ssrLoadModule("/src/atlas/navigation.ts");
  const { company, registerName } = await vite.ssrLoadModule(
    "/src/atlas/fleet.ts",
  );
  const { profile, goodsById } = await vite.ssrLoadModule(
    "/src/atlas/markets.ts",
  );
  const unpack = (path) => {
    const b = gunzipSync(readFileSync(root + path + ".bin"));
    return new Int32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  };
  const coast = new Coast(unpack("shore")),
    nav = new Fairways(unpack("lanes"));
  const routes = [],
    tiles = {},
    calls = {};
  const towns = ports.map((p) => p.town);
  // Frozen home ports of the original 128-slot blocks, in NPC id order.
  const registry = JSON.parse(
    readFileSync(new URL("./registry.json", import.meta.url)),
  );
  const byId = new Map(towns.map((t) => [t.id, t]));
  const pairs = new Set();
  // Sparse fairway gates can send neighbouring harbours far offshore.
  // Try a single clear turning point on either side of the chord.
  function passage(from, to, pair) {
    const { stops } = nav.plan(coast, from, to);
    const limit = 2.5 * distance(from, to);
    if (
      stops &&
      (pair === "gn-259289/gn-261721" ||
        stops.reduce(
          (sum, p, i) => sum + distance(stops[i - 1] ?? from, p),
          0,
        ) <= limit)
    )
      return stops;
    if (!stops) return;
    for (const [a, b] of [
      [from, to],
      [stops[0], stops.at(-2)],
    ]) {
      const dx = b.x - a.x,
        dz = b.z - a.z;
      for (const offset of [0.05, 0.15, 0.3, 0.5, 0.75, 1])
        for (const t of [0.5, 0, 1])
          for (const side of [-offset, offset]) {
            const p = {
              x: Math.round(a.x + t * dx - side * dz),
              z: Math.round(a.z + t * dz + side * dx),
            };
            if (
              inChart(p.x, p.z) &&
              distance(from, a) +
                distance(a, p) +
                distance(p, b) +
                distance(b, to) <=
                limit &&
              coast.clearLeg(a, p, 31) &&
              coast.clearLeg(p, b, 31)
            )
              return a === from ? [p, to] : [a, p, b, to];
          }
    }
  }
  function connect(a, index, range = Infinity) {
    if (calls[a.id]?.length >= 3) return false;
    const near = towns
      .filter((b) => distance(a.approach, b.approach) > 500)
      .sort(
        (b, c) =>
          distance(a.approach, b.approach) - distance(a.approach, c.approach),
      );
    for (const b of near.slice(0, 12)) {
      if (distance(a.approach, b.approach) > range) return false;
      const pair = [a.id, b.id].sort().join("/");
      if (pairs.has(pair) || calls[b.id]?.length >= 3) continue;
      const path = passage(a.approach, b.approach, pair);
      if (!path) continue;
      addRoute(a, b, index, pair, path, "coastal");
      return true;
    }
    return false;
  }

  // Cut across both arms of a fairway dogleg. A gate can be far from
  // land even when neither adjacent harbour can see the other directly.
  function trim(points) {
    const mix = (a, b, t) => ({
      x: Math.round(a.x + t * (b.x - a.x)),
      z: Math.round(a.z + t * (b.z - a.z)),
    });
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i - 1],
        b = points[i],
        c = points[i + 1];
      if (Math.min(distance(a, b), distance(b, c)) < 5000) continue;
      for (const t of [
        0.98, 0.94, 0.875, 0.75, 0.5, 0.25, 0.125, 0.0625, 0.03,
      ]) {
        const left = mix(b, a, t),
          right = mix(b, c, t);
        if (
          distance(left, right) < 2 ||
          !coast.clearLeg(left, right, 31) ||
          !coast.clearLeg(a, left, 31) ||
          !coast.clearLeg(right, c, 31)
        )
          continue;
        points.splice(i, 1, left, right);
        i++;
        break;
      }
    }
    for (let i = 0; i < points.length - 2; i++) {
      for (let j = points.length - 1; j > i + 1; j--) {
        if (coast.clearLeg(points[i], points[j], 31)) {
          points.splice(i + 1, j - i - 1);
          break;
        }
      }
    }
  }

  const rigs = {
    coastal: { hullId: "lateen-coaster" },
    regional: { hullId: "hero-merchant", role: "Regional carrier" },
    trunk: { hullId: "three-mast-trader", role: "Long-haul trader" },
  };
  const services = JSON.parse(
    readFileSync(new URL("./services.json", import.meta.url)),
  );
  const exports = services.exports;
  let offshore = 0;
  function addRoute(a, b, index, pair, path, tier, circuit = false) {
    const points = [a.approach, ...path];
    if (
      tier !== "coastal" ||
      points.some((p, i) => i && distance(points[i - 1], p) > 15000)
    ) {
      for (let pass = 0; pass < 4; pass++) trim(points);
    }
    let length = 0;
    const line = [[a.approach.x, a.approach.z, 0]];
    const keys = new Set();
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1],
        q = points[i],
        d = distance(p, q);
      if (!coast.clearLeg(p, q, 31)) throw Error(a.name);
      for (let j = 0; j <= Math.ceil(d / 500); j++) {
        const t = j / Math.ceil(d / 500);
        keys.add(
          Math.floor((p.x + (q.x - p.x) * t) / 5000) +
            "," +
            Math.floor((p.z + (q.z - p.z) * t) / 5000),
        );
      }
      length += d;
      line.push([q.x, q.z, Math.round(length)]);
    }
    pairs.add(pair);
    const outbound = exports[a.name] ?? profile(a).supply;
    const inbound =
      exports[b.name] ??
      (profile(b).supply === outbound ? profile(a).demand : profile(b).supply);
    // Each trip includes a 25 second turnaround at its destination.
    const trip = Math.ceil(length / 4.5) * 1000 + 25000;
    const count =
      tier === "trunk"
        ? 12
        : tier === "regional"
          ? 16
          : a.rank + b.rank === 8
            ? 27
            : Math.min(44, 28 + 8 * (8 - a.rank - b.rank));
    if (tier !== "coastal") {
      const gap = distance(a.approach, b.approach);
      if (
        length > (circuit ? 2.5 : 1.6) * gap ||
        (!circuit &&
          tier === "regional" &&
          (Math.max(a.rank, b.rank) > 2 || gap < 150000 || gap > 625000))
      )
        throw Error("Invalid passage " + pair);
      // A disc centred halfway along a clear leg gives a conservative
      // lower bound on distance to any shore, including small islands.
      if (
        points.some((q, i) => {
          if (!i) return false;
          const p = points[i - 1],
            mid = { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 };
          return coast.clearLeg(mid, mid, 75000);
        })
      )
        offshore++;
    }
    const metres = line.at(-1)[2];
    for (const point of line)
      point[2] = Math.round((point[2] * (trip - 25000)) / metres);
    if (line.some((p, i) => i > 0 && line[i - 1][2] >= p[2]))
      throw Error("Non-increasing leg times for " + a.id);
    routes[index] = {
      a: a.id,
      b: b.id,
      from: a.name,
      to: b.name,
      outbound,
      inbound,
      line,
      trip,
      count,
      tier,
      ...rigs[tier],
    };
    for (const key of keys) (tiles[key] ??= []).push(index);
    for (const id of [a.id, b.id]) (calls[id] ??= []).push(index);
  }
  const vacancies = [];
  for (const [index, id] of registry.entries())
    if (!connect(byId.get(id), index)) vacancies.push(index);
  routes.length = registry.length;

  for (const a of towns) {
    if (registry.includes(a.id)) continue;
    if (connect(a, vacancies[0] ?? routes.length)) vacancies.shift();
  }
  for (const a of towns)
    if (calls[a.id]?.length === 1) connect(a, routes.length, 20000);
  if (vacancies.length) throw Error("Missing registry blocks");
  const crossings = JSON.parse(
    readFileSync(new URL("./crossings.json", import.meta.url)),
  );
  for (const tier of ["coastal", "regional", "trunk"]) {
    for (const [from, to] of crossings[tier]) {
      const a = byId.get(from),
        b = byId.get(to);
      const pair = [from, to].sort().join("/");
      if (!a || !b || a === b || pairs.has(pair))
        throw Error("Invalid crossing " + pair);
      const { stops } = nav.plan(coast, a.approach, b.approach);
      if (!stops) throw Error("Unreachable " + pair);
      addRoute(a, b, routes.length, pair, stops, tier);
    }
  }
  const byName = new Map(towns.map((t) => [t.name, t]));
  // Append services after the existing registry so saved assignment IDs stay stable.
  for (const [from, to] of services.regional) {
    const a = byName.get(from),
      b = byName.get(to);
    const pair = [a.id, b.id].sort().join("/");
    if (pairs.has(pair)) throw Error(pair);
    addRoute(
      a,
      b,
      routes.length,
      pair,
      nav.plan(coast, a.approach, b.approach).stops,
      "regional",
    );
  }
  for (const { name, calls: itinerary } of services.circuits) {
    const index = routes.length,
      stops = [],
      line = [];
    // Each leg contributes its own tiles under the same route id. Its last
    // point and the next leg's first point bracket a stationary dwell.
    let departMs = 0,
      first;
    for (const [i, [from, goods, dwellMs]] of itinerary.entries()) {
      const [to, , pause] = itinerary[(i + 1) % itinerary.length];
      const a = byName.get(from),
        b = byName.get(to);
      addRoute(
        a,
        b,
        index,
        from + "/" + to,
        nav.plan(coast, a.approach, b.approach).stops,
        "trunk",
        true,
      );
      const leg = routes[index];
      first ??= leg;
      stops.push({ port: a.id, name: from, goods, dwellMs, departMs });
      for (const [x, z, t] of leg.line) line.push([x, z, t + departMs]);
      departMs = line.at(-1)[2] + pause;
    }
    line.push([line[0][0], line[0][1], departMs]);
    routes[index] = {
      ...first,
      name,
      stops,
      line,
      trip: departMs / 2,
      outbound: stops[0].goods,
      inbound: stops.at(-1).goods,
    };
  }
  for (const lane of routes) {
    for (const goods of lane.stops?.map((s) => s.goods) ?? [
      lane.outbound,
      lane.inbound,
    ])
      if (!goodsById.has(goods)) throw Error("Unknown cargo " + goods);
  }
  for (const bucket of [...Object.values(tiles), ...Object.values(calls)])
    bucket.splice(0, bucket.length, ...new Set(bucket));
  for (const town of towns)
    if (
      town.rank === 1 &&
      !calls[town.id]?.some((i) => routes[i].tier !== "coastal")
    )
      throw Error(town.name);
  const bases = ["Algiers", "Tunis (La Goulette)", "Tripoli", "Valletta"].map(
    (n) => byName.get(n).approach,
  );
  const landfalls = new Set(
    routes.filter((r) => r.tier === "trunk").flatMap((t) => [t.a, t.b]),
  );
  const patrolRoutes = routes.flatMap((r, i) => {
    const near = [r.a, r.b].some((id) =>
      bases.some((p) => distance(p, byId.get(id).approach) < 60000),
    );
    return near ||
      r.tier === "trunk" ||
      landfalls.has(r.a) ||
      landfalls.has(r.b)
      ? [i]
      : [];
  });
  save("corsairs.json", patrolRoutes);
  console.log({ offshore });
  if (offshore < 12 || routes.reduce((sum, r) => sum + r.count, 0) > 38000)
    throw Error("Shipping coverage or budget");
  // A reassigned block keeps its registered home. Multiple services can
  // now share a home, so choose a non-overlapping slice of the name book.
  const used = new Set();
  for (const [index, lane] of routes.entries()) {
    const home = byId.get(registry[index])?.name ?? lane.from;
    const short =
      new Map([
        ["Marina di Ardea-Tor San Lorenzo", "Marina di Ardea"],
        ["Santa Caterina dello Ionio Marina", "Santa Caterina"],
      ]).get(home) ?? home;
    for (let seed = index; ; seed++) {
      if (seed > index + 1000) throw Error("No names available at " + home);
      // Reserve retired coastal names so later blocks keep their seeds.
      const slots =
        lane.tier === "coastal" ? Math.max(28, lane.count) : lane.count;
      const names = Array.from({ length: slots }, (_, slot) =>
        registerName(
          seed,
          slot,
          short,
          company(index * 128 + slot + 1, patrolRoutes.includes(index)).faction,
        ),
      );
      if (names.some((name) => used.has(name) || name.length > 48)) continue;
      for (const name of names) used.add(name);
      if (seed !== index || short !== lane.from)
        lane.register = { seed, home: short };
      break;
    }
  }
  console.log({
    routes: routes.length,
    ports: Object.keys(calls).length,
  });
  function save(file, data) {
    const value = JSON.stringify(data) + "\n";
    if (process.argv.includes("--check")) {
      if (readFileSync(root + file, "utf8") !== value)
        throw Error("Regenerate " + file);
    } else writeFileSync(root + file, value);
  }
  assignPatrols(routes, tiles, coast, inChart, patrolRoutes);
  save("shipping.json", { routes, tiles, calls });
} finally {
  await vite.close();
}
