// From frontend, run node ../tools/world/mediterranean/fishing-boats.mjs [--check].
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../../../frontend/package.json", import.meta.url),
);
const { createServer } = await import(require.resolve("vite"));
const root = "../shared/data/world/mediterranean/";
const read = (path) => JSON.parse(readFileSync(root + path, "utf8"));
const { towns } = read("../../economy/port-goods.json");
const { tickSeconds } = read("../../economy/coastal-markets.json");
const { fishing } = read("../../economy/lab-trade.json");
const { grounds } = read("fishing-grounds.json");
const banks = read("banks.json");
const vite = await createServer({
  root: "apps/ocean-lab",
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { Coast, ports, distance } = await vite.ssrLoadModule(
    "/src/atlas/geography.ts",
  );
  const { Fairways } = await vite.ssrLoadModule("/src/atlas/navigation.ts");
  const unpack = (name) => {
    const b = gunzipSync(readFileSync(root + name + ".bin"));
    return new Int32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  };
  const coast = new Coast(unpack("shore")),
    fairways = new Fairways(unpack("lanes"));
  const boats = {};
  // One local boat per home. Keep every alternate mark reachable on the same timetable.
  function schedule(home, id, spots) {
    const { town } = home;
    if (boats[town.id] || !towns[town.id].staples.includes("fresh-fish"))
      return;
    const paths = [];
    let longest = 0;
    for (const spot of spots) {
      const { stops } = fairways.plan(coast, town.approach, spot);
      if (!stops) return;
      const path = [town.approach, ...stops];
      let length = 0;
      for (let i = 1; i < path.length; i++) {
        if (!coast.clearLeg(path[i - 1], path[i], 40)) return;
        length += distance(path[i - 1], path[i]);
      }
      if (length > 65000) return;
      longest = Math.max(longest, length);
      paths.push(path.map((p) => [p.x, p.z]));
    }
    const legSec = Math.ceil(longest / 4);
    const period = Math.ceil(
      (2 * legSec + fishing.maxCastSec + 300) / tickSeconds,
    );
    boats[town.id] = {
      ground: id,
      period,
      phase: Number(town.id.slice(3)) % period,
      legSec,
      paths,
    };
  }
  for (const p of ports)
    if (banks[p.town.id]) schedule(p, "coastal:" + p.town.id, banks[p.town.id]);
  for (const g of grounds) {
    if (!g.spots) continue;
    const d = (p) => distance(p, g.spots[0]);
    for (const home of ports
      .filter((p) => d(p) < 60000)
      .sort((a, b) => d(a) - d(b))) {
      if (boats[home.town.id]) continue;
      schedule(home, g.id, g.spots);
      if (boats[home.town.id]) break;
    }
  }
  const path = root + "fishing-boats.json",
    out = JSON.stringify(boats) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync(path, "utf8") !== out)
      throw Error("Regenerate fishing routes");
  } else writeFileSync(path, out);
  console.log("Surveyed fishing circuits", Object.keys(boats).length);
} finally {
  await vite.close();
}
