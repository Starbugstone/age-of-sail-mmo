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
  const { profile } = await vite.ssrLoadModule("/src/atlas/markets.ts");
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
      const points = [a.approach, ...path];
      // Pull offshore bends toward their chord, retaining both harbour legs.
      for (let i = 1; i < points.length - 1; i++) {
        const a = points[i - 1],
          b = points[i],
          c = points[i + 1];
        if (Math.min(distance(a, b), distance(b, c)) < 15000) continue;
        for (const t of [1, 0.875, 0.75, 0.5, 0.25]) {
          const p = {
            x: Math.round(b.x + t * ((a.x + c.x) / 2 - b.x)),
            z: Math.round(b.z + t * ((a.z + c.z) / 2 - b.z)),
          };
          if (
            distance(a, p) + distance(p, c) < distance(a, b) + distance(b, c) &&
            coast.clearLeg(a, p, 31) &&
            coast.clearLeg(p, c, 31)
          ) {
            points[i] = p;
            break;
          }
        }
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
      const outbound = profile(a).supply;
      const inbound =
        profile(b).supply === outbound ? profile(a).demand : profile(b).supply;
      // Each trip includes a 25 second turnaround at its destination.
      const trip = Math.ceil(length / 4.5) * 1000 + 25000;
      const count = Math.min(44, 28 + 8 * (8 - a.rank - b.rank));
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
      };
      for (const key of keys) (tiles[key] ??= []).push(index);
      for (const id of [a.id, b.id]) (calls[id] ??= []).push(index);
      return true;
    }
    return false;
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
      const names = Array.from({ length: lane.count }, (_, slot) =>
        registerName(
          seed,
          slot,
          short,
          company(index * 128 + slot + 1).faction,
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
  assignPatrols(routes, tiles, coast, inChart);
  save("shipping.json", { routes, tiles, calls });
} finally {
  await vite.close();
}
