// Run from frontend/ with npm run test:trade-tools.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { hullFootprint } from "../../frontend/packages/contracts/src/footprint.ts";
import { patrol } from "../../frontend/packages/trade-lab/src/patrol.ts";
import { elevation } from "../wildlife/bake-habitats.mjs";

const root = new URL("../../shared/data/", import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const { rescue } = json("economy/lab-contracts.json");
const { settlements } = json("economy/settlements.json");
const region = json("world/lab-region/manifest.json");
const hulls = readdirSync(new URL("ships/", root))
  .filter((name) => name.endsWith(".json") && !["guns.json", "repairs.json"].includes(name))
  .map((name) => json(`ships/${name}`));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// A ship can throw the line with its centre on the rim, facing any direction.
const hullRadius = Math.max(
  ...hulls.flatMap(hullFootprint).map((p) => Math.hypot(p.x, p.z)),
);
const reach = rescue.rangeM + hullRadius;
const deepestDraft = Math.max(...hulls.map((h) => h.draftLoadedM));

test("the three rescue circles are distinct and clear of ports and the Red Kestrel", () => {
  assert.equal(rescue.sites.length, 3);
  assert.ok(rescue.rangeM > 0 && hullRadius > 0);
  for (const [i, { name, pos }] of rescue.sites.entries()) {
    for (const other of rescue.sites.slice(0, i))
      assert.ok(
        distance(pos, other.pos) > 2 * reach,
        `${name} overlaps ${other.name}`,
      );
    for (const port of settlements) {
      assert.ok(
        distance(pos, port.harbour) > reach + port.dockRadiusM,
        `${name} overlaps ${port.name} anchorage`,
      );
      // The quay-to-berth span encloses the stone landing and cross-jetty at both ports.
      assert.ok(
        distance(pos, port.quay) > reach + distance(port.quay, port.berth),
        `${name} at ${port.name} landing`,
      );
    }
    assert.ok(
      distance(pos, patrol.centre) > reach + patrol.radiusM,
      `${name} overlaps ${patrol.name}`,
    );
  }
});

for (const { name, pos } of rescue.sites) {
  test(`${name} has deep water under every loaded hull throughout the rescue circle`, () => {
    const { minX, maxX, minZ, maxZ } = region.bounds;
    const step = region.chunkSize / region.cellsPerChunk;
    // Each terrain triangle is planar. An extra cell diagonal includes every
    // vertex of every triangle touching the disc, even between hull probes.
    const extent = reach + Math.SQRT2 * step;
    assert.ok(pos.x - extent >= minX && pos.x + extent <= maxX);
    assert.ok(pos.z - extent >= minZ && pos.z + extent <= maxZ);
    const west = minX + Math.ceil((pos.x - extent - minX) / step) * step;
    const south = minZ + Math.ceil((pos.z - extent - minZ) / step) * step;
    for (let x = west; x <= pos.x + extent; x += step)
      for (let z = south; z <= pos.z + extent; z += step) {
        if (distance(pos, { x, z }) > extent) continue;
        const depth = -elevation(x, z);
        // Keep the same six metres under the loaded keel as the anchorage survey.
        assert.ok(depth >= deepestDraft + 6, `${depth} m deep at (${x}, ${z})`);
      }
  });
}
