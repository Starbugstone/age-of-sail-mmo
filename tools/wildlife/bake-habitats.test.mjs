import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bake, elevation } from "./bake-habitats.mjs";
const read = (file) =>
  readFileSync(
    new URL("../../shared/data/wildlife/" + file, import.meta.url),
    "utf8",
  );

test("regeneration gives identical published bytes and species clearance across every section", () => {
  const text = read("lab-region-habitats.json");
  for (let i = 0; i < 2; i++)
    assert.equal(JSON.stringify(bake(), null, 2) + "\n", text);
  const grid = JSON.parse(text),
    species = JSON.parse(read("species.json")).species;
  for (const p of grid.anchors) {
    const s = species.find((s) => s.id === p.speciesId);
    assert.ok(s.habitats.includes(p.habitat));
    assert.equal(p.depthM, Math.floor(-elevation(p.x, p.z)));
    assert.ok(Number.isInteger(p.x) && Number.isInteger(p.z));
    if (s.land) {
      const h = elevation(p.x, p.z);
      assert.ok(h >= s.land.minElevationM && h <= s.land.maxElevationM);
    }
    if (s.id === "monk-seal")
      assert.ok(elevation(p.x, p.z) >= 0.6 && elevation(p.x, p.z) <= 2);
    if (!s.minDepthM) continue;
    const end = p.to ?? p;
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(end.x - p.x, end.z - p.z) / 25),
    );
    for (let i = 0; i <= steps; i++)
      for (const offset of [-8, 0, 8])
        assert.ok(
          -elevation(
            p.x + ((end.x - p.x) * i) / steps + offset,
            p.z + ((end.z - p.z) * i) / steps + offset,
          ) >= s.minDepthM,
        );
  }
  assert.ok(
    grid.anchors.some((p) => p.speciesId === "bottlenose-dolphin" && p.to),
  );
  assert.ok(
    !grid.anchors.some((p) =>
      ["striped-dolphin", "fin-whale", "sperm-whale"].includes(p.speciesId),
    ),
  );
});
