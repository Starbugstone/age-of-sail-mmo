// Run from frontend after regenerating the Mediterranean atlas and fairways.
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
  const { profile } = await vite.ssrLoadModule("/src/atlas/markets.ts");
  const unpack = (path) => {
    const b = gunzipSync(readFileSync(root + path + ".bin"));
    return new Int32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  };
  const coast = new Coast(unpack("shore")),
    nav = new Fairways(unpack("lanes"));
  const routes = [],
    banks = {},
    tiles = {},
    calls = {};
  function fishing(town) {
    const spots = [];
    for (let r = 100; r <= 1000 && spots.length < 3; r += 25) {
      for (let j = 0; j < 48 && spots.length < 3; j++) {
        const angle = j * 2.39996;
        const p = {
          x: Math.round(town.landing.x + Math.sin(angle) * r),
          z: Math.round(town.landing.z + Math.cos(angle) * r),
        };
        const depth = -coast.elevationAt(p.x, p.z);
        if (
          inChart(p.x, p.z) &&
          depth >= 24 &&
          depth <= 30 &&
          spots.every((s) => distance(p, s) > 100) &&
          coast.clearLeg(p, town.approach, 31)
        )
          spots.push(p);
      }
    }
    return spots;
  }
  const towns = ports.map((p) => p.town);
  for (const a of towns) {
    const spots = fishing(a);
    if (spots.length) banks[a.id] = spots;
    const near = towns
      .filter((b) => distance(a.approach, b.approach) > 500)
      .sort(
        (b, c) =>
          distance(a.approach, b.approach) - distance(a.approach, c.approach),
      );
    for (const b of near.slice(0, 12)) {
      if (routes.some((r) => r.a === b.id && r.b === a.id)) break;
      const path = nav.plan(coast, a.approach, b.approach);
      if (!path.stops) continue;
      const points = [a.approach, ...path.stops];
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
      const index = routes.length;
      const outbound = profile(a).supply;
      const inbound =
        profile(b).supply === outbound ? profile(a).demand : profile(b).supply;
      // Each trip includes a 25 second turnaround at its destination.
      const trip = Math.ceil(length / 4.5) * 1000 + 25000;
      const count = Math.max(2, Math.min(128, Math.round(length / 310)));
      const metres = line.at(-1)[2];
      for (const point of line)
        point[2] = Math.round((point[2] * (trip - 25000)) / metres);
      if (line.some((p, i) => i > 0 && line[i - 1][2] >= p[2]))
        throw Error("Non-increasing leg times for " + a.id);
      routes.push({
        a: a.id,
        b: b.id,
        from: a.name,
        to: b.name,
        outbound,
        inbound,
        line,
        trip,
        count,
      });
      for (const key of keys) (tiles[key] ??= []).push(index);
      for (const id of [a.id, b.id]) (calls[id] ??= []).push(index);
      break;
    }
  }
  console.log({
    routes: routes.length,
    ports: Object.keys(calls).length,
    banks: Object.keys(banks).length,
  });
  function save(file, data) {
    const value = JSON.stringify(data) + "\n";
    if (process.argv.includes("--check")) {
      if (readFileSync(root + file, "utf8") !== value)
        throw Error("Regenerate " + file);
    } else writeFileSync(root + file, value);
  }
  save("banks.json", banks);
  save("shipping.json", { routes, tiles, calls });
} finally {
  await vite.close();
}
