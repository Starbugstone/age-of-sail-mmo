// Checks the lab settlements and fishing grounds against the region terrain (Node test runner).
// Run from frontend/: npm run test:trade-tools.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { elevation } from "../wildlife/bake-habitats.mjs";

const root = new URL("../../shared/data/", import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const { settlements } = json("economy/settlements.json");
const { grounds } = json("economy/fishing-grounds.json");
const manifest = json("world/lab-region/manifest.json");
const habitats = json("wildlife/lab-region-habitats.json");
const anchorGear = json("sailing/anchor.json");
const hulls = ["hero-merchant", "lateen-coaster", "three-mast-trader"].map(
  (id) => json(`ships/${id}.json`),
);
const deepestDraft = Math.max(...hulls.map((h) => h.draftLoadedM));
const spawn = manifest.spawn.pos;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test("each settlement stands on land with its anchorage in navigable, anchorable water", () => {
  for (const s of settlements) {
    const place = manifest.places.find((p) => p.id === s.placeId);
    assert.ok(place, `${s.id} names chart place ${s.placeId}`);
    assert.ok(dist(place.pos, s.pos) < 250, `${s.id} is beside ${place.name}`);
    assert.ok(
      elevation(s.pos.x, s.pos.z) > 5,
      `${s.id} village centre on land`,
    );
    const quay = elevation(s.quay.x, s.quay.z);
    assert.ok(
      quay > -3 && quay < 1,
      `${s.id} quay at the waterline (${quay.toFixed(2)} m)`,
    );
    const depth = -elevation(s.harbour.x, s.harbour.z);
    assert.ok(
      depth >= deepestDraft + 6,
      `${s.id} anchorage ${depth.toFixed(1)} m clears the deepest laden draft`,
    );
    assert.ok(
      depth <= anchorGear.maxDepthM,
      `${s.id} anchorage within the ${anchorGear.maxDepthM} m cable`,
    );
    // The quay faces the anchorage: the seaward bearing points from quay to harbour within 20°.
    const bearing =
      ((Math.atan2(s.harbour.x - s.quay.x, s.harbour.z - s.quay.z) * 180) /
        Math.PI +
        360) %
      360;
    assert.ok(
      Math.abs(((bearing - s.quay.seawardDeg + 540) % 360) - 180) <= 20,
      `${s.id} quay faces its anchorage`,
    );
    // Most of the docking circle is water deeper than 4 m, so a captain can reach it without a shoal.
    let deep = 0,
      n = 0;
    for (let dz = -s.dockRadiusM; dz <= s.dockRadiusM; dz += 5)
      for (let dx = -s.dockRadiusM; dx <= s.dockRadiusM; dx += 5) {
        if (dx * dx + dz * dz > s.dockRadiusM ** 2) continue;
        n++;
        if (elevation(s.harbour.x + dx, s.harbour.z + dz) < -4) deep++;
      }
    assert.ok(
      deep / n > 0.7,
      `${s.id} docking circle ${(100 * deep) / n}% clear water`,
    );
  }
});

test("the shoal ground sits on a tuna anchor in open water 1.5–2.5 km from the spawn", () => {
  const shoal = grounds.find((g) => g.kind === "shoal");
  const d = dist(shoal.centre, spawn);
  assert.ok(d >= 1500 && d <= 2500, `shoal ${d.toFixed(0)} m from the spawn`);
  assert.ok(
    habitats.anchors.some(
      (a) =>
        a.speciesId === "bluefin-tuna" &&
        a.x === shoal.centre.x &&
        a.z === shoal.centre.z,
    ),
    "shoal centre is a bluefin-tuna placement, so feeding bouts come from the shared schedule",
  );
  for (let a = 0; a < 360; a += 15) {
    const x = shoal.centre.x + Math.sin((a * Math.PI) / 180) * shoal.radiusM;
    const z = shoal.centre.z + Math.cos((a * Math.PI) / 180) * shoal.radiusM;
    assert.ok(elevation(x, z) < -40, `shoal rim at ${a}° is open water`);
  }
});

test("the reef ground lies over rock near Capo dei Franti, deep enough to fish and anchor", () => {
  const reef = grounds.find((g) => g.kind === "reef");
  const cape = manifest.places.find((p) => p.id === "cape");
  assert.ok(dist(reef.centre, cape.pos) < 600, "near Capo dei Franti");
  const depth = -elevation(reef.centre.x, reef.centre.z);
  assert.ok(
    depth > deepestDraft + 6 && depth <= anchorGear.maxDepthM,
    `reef centre ${depth.toFixed(1)} m deep`,
  );
  const seal = json("wildlife/lab-region.json").sites.find(
    (s) => s.id === "grotta-della-foca",
  );
  assert.ok(
    dist(reef.centre, seal.pos) > reef.radiusM + seal.radiusM,
    "clear of the monk seal cave",
  );
});

test("no ground overlaps a docking circle", () => {
  for (const g of grounds)
    for (const s of settlements)
      assert.ok(
        dist(g.centre, s.harbour) > g.radiusM + s.dockRadiusM,
        `${g.id} clear of ${s.id}`,
      );
});

test("every possible daily centre has a clear disc, including a loaded hull on its rim", () => {
  const { areas, regionId, hullClearanceM } = json(
    "economy/fishing-areas.json",
  );
  assert.equal(regionId, manifest.regionId);
  assert.ok(hulls.every((h) => h.lengthM / 2 <= hullClearanceM));
  const { minX, minZ, maxX, maxZ } = manifest.bounds;
  const step = manifest.chunkSize / manifest.cellsPerChunk;
  const seal = json("wildlife/lab-region.json").sites.find(
    (s) => s.id === "grotta-della-foca",
  );
  const cape = manifest.places.find((p) => p.id === "cape");
  for (const { groundId, offsetM, banks, minDepthM } of areas) {
    const ground = grounds.find((g) => g.id === groundId);
    const shift = Math.SQRT2 * offsetM;
    const reach = ground.radiusM + shift;
    const extent = reach + hullClearanceM + Math.SQRT2 * step;
    assert.ok(minDepthM >= deepestDraft + 6);
    assert.equal(banks.length, 2);
    for (const a of banks[0])
      for (const b of banks[1])
        assert.ok(dist(a, b) > reach * 2, "consecutive days never overlap");
    for (const p of banks.flat()) {
      assert.ok(
        p.x - extent > minX &&
          p.x + extent < maxX &&
          p.z - extent > minZ &&
          p.z + extent < maxZ,
      );
      for (const s of settlements)
        assert.ok(dist(p, s.harbour) > reach + s.dockRadiusM);
      if (ground.kind === "shoal") {
        assert.ok(shift < ground.radiusM);
        assert.ok(
          habitats.anchors.some(
            (a) =>
              a.speciesId === "bluefin-tuna" &&
              a.habitat === "open-sea" &&
              dist(a, p) === 0,
          ),
        );
      } else {
        assert.ok(dist(p, cape.pos) + shift < 600);
        assert.ok(dist(p, seal.pos) > reach + seal.radiusM);
        for (let dx = -offsetM; dx <= offsetM; dx++)
          for (let dz = -offsetM; dz <= offsetM; dz++)
            assert.ok(
              -elevation(p.x + dx, p.z + dz) <= anchorGear.maxDepthM,
              "anchorable reef centre",
            );
      }
      // The vertices of every triangle under every possible circle are inside this envelope.
      let shallowest = Infinity;
      for (
        let i = Math.ceil((p.x - extent - minX) / step);
        minX + i * step <= p.x + extent;
        i++
      )
        for (
          let j = Math.ceil((p.z - extent - minZ) / step);
          minZ + j * step <= p.z + extent;
          j++
        ) {
          const x = minX + i * step,
            z = minZ + j * step;
          if (dist(p, { x, z }) <= extent)
            shallowest = Math.min(shallowest, -elevation(x, z));
        }
      assert.ok(
        shallowest >= minDepthM,
        `${groundId} at ${p.x},${p.z} has ${shallowest} m of water`,
      );
    }
  }
});
