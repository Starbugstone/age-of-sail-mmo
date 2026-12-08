// Run from any directory with Node 24. No clock, randomness or network inputs.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const root = new URL("../../shared/data/", import.meta.url);
const json = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const region = json("wildlife/lab-region.json");
const species = json("wildlife/species.json").species;
const manifest = json("world/lab-region/manifest.json");
const chart = json("world/lab-region/chart.json");
const bytes = gunzipSync(
  readFileSync(new URL("world/lab-region/tiles.bin", root)),
);
const { minX, minZ, maxX, maxZ } = manifest.bounds;
const { chunkSize, cellsPerChunk: n } = manifest;
const step = chunkSize / n;
const tilesWide = (maxX - minX) / chunkSize;
const tileCountZ = (maxZ - minZ) / chunkSize;
const size = region.schedule.cellSizeM;
const columns = (maxX - minX) / size,
  rows = (maxZ - minZ) / size;
const rules = region.bake;
const cellAt = (x, z) =>
  Math.floor((z - minZ) / size) * columns + Math.floor((x - minX) / size);
const inside = (x, z) => x >= minX && z >= minZ && x < maxX && z < maxZ;

function nodeHeight(ix, iz) {
  const cx = Math.min(tilesWide - 1, Math.floor(ix / n));
  const cz = Math.min(tileCountZ - 1, Math.floor(iz / n));
  const offset =
    (cz * tilesWide + cx) * (n + 1) ** 2 * 3 +
    ((iz - cz * n) * (n + 1) + ix - cx * n) * 2;
  return bytes.readInt16LE(offset) / 10;
}

export function elevation(x, z) {
  const gx = (x - minX) / step,
    gz = (z - minZ) / step;
  const ix = Math.floor(gx),
    iz = Math.floor(gz);
  const a = gx - ix,
    b = gz - iz;
  return (
    (nodeHeight(ix, iz) * (1 - a) + nodeHeight(ix + 1, iz) * a) * (1 - b) +
    (nodeHeight(ix, iz + 1) * (1 - a) + nodeHeight(ix + 1, iz + 1) * a) * b
  );
}

// All four vertices bound the bilinear surface. Cover every terrain square under the
// segment as well as a 12 m corridor on either side for the pod's formation.
function clearWater(a, b, depth) {
  const pieces = Math.max(
    1,
    Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / rules.laneSampleStepM),
  );
  let prev = a;
  for (let i = 1; i <= pieces; i++) {
    const next = {
      x: a.x + ((b.x - a.x) * i) / pieces,
      z: a.z + ((b.z - a.z) * i) / pieces,
    };
    const x0 = Math.min(prev.x, next.x) - 12,
      x1 = Math.max(prev.x, next.x) + 12;
    const z0 = Math.min(prev.z, next.z) - 12,
      z1 = Math.max(prev.z, next.z) + 12;
    if (!inside(x0, z0) || !inside(x1, z1)) return false;
    for (
      let iz = Math.floor((z0 - minZ) / step);
      iz <= Math.ceil((z1 - minZ) / step);
      iz++
    )
      for (
        let ix = Math.floor((x0 - minX) / step);
        ix <= Math.ceil((x1 - minX) / step);
        ix++
      )
        if (nodeHeight(ix, iz) > -depth) return false;
    prev = next;
  }
  return true;
}

function distanceToRings(p, rings) {
  let nearest = Infinity;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b.x - a.x,
        dz = b.z - a.z;
      const t = Math.max(
        0,
        Math.min(
          1,
          ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1),
        ),
      );
      nearest = Math.min(
        nearest,
        (p.x - a.x - dx * t) ** 2 + (p.z - a.z - dz * t) ** 2,
      );
    }
  }
  return Math.sqrt(nearest);
}

function habitat(p) {
  const h = elevation(p.x, p.z),
    shore = distanceToRings(p, chart.coastlines);
  if (h >= 0)
    return h <= rules.shoreLandMaxElevationM &&
      shore <= rules.shoreLandMaxDistanceM
      ? "shore-land"
      : null;
  if (
    region.sites.some(
      (s) =>
        s.habitat === "reef" &&
        Math.hypot(p.x - s.pos.x, p.z - s.pos.z) <= s.radiusM + rules.reefHaloM,
    ) ||
    (shore > rules.reefHaloM &&
      distanceToRings(p, chart.shallows) <= rules.reefHaloM)
  )
    return "reef";
  return -h >= rules.openSeaMinDepthM && shore >= rules.openSeaMinShoreDistanceM
    ? "open-sea"
    : "coast";
}

function siteAnchor(site, s) {
  let best,
    nearest = Infinity;
  for (let dz = -site.radiusM; dz <= site.radiusM; dz += 4)
    for (let dx = -site.radiusM; dx <= site.radiusM; dx += 4) {
      const d = dx * dx + dz * dz,
        x = site.pos.x + dx,
        z = site.pos.z + dz;
      if (d > site.radiusM ** 2 || d >= nearest || !inside(x, z)) continue;
      const h = elevation(x, z);
      if (
        s.id === "monk-seal" &&
        (h < 0.6 ||
          h > 2 ||
          (elevation(x, z + 8) > 0 &&
            elevation(x, z - 8) > 0 &&
            elevation(x + 8, z) > 0 &&
            elevation(x - 8, z) > 0))
      )
        continue;
      if (s.land) {
        const slope =
          Math.hypot(
            elevation(x + 2, z) - elevation(x - 2, z),
            elevation(x, z + 2) - elevation(x, z - 2),
          ) / 4;
        if (
          h < s.land.minElevationM ||
          h > s.land.maxElevationM ||
          slope > s.land.maxSlope
        )
          continue;
      } else if (s.id !== "monk-seal" && h < 0.5) continue;
      nearest = d;
      best = { x, z };
    }
  if (!best)
    throw new Error("No eligible anchor at " + site.id + " for " + s.id);
  return best;
}

export function bake() {
  const cells = [],
    anchors = [];
  const add = (p, s, habitat, extra = {}) =>
    anchors.push({
      ...p,
      cell: cellAt(p.x, p.z),
      speciesId: s.id,
      habitat,
      depthM: Math.floor(-elevation(p.x, p.z)),
      ...extra,
    });
  for (let iz = 0; iz < rows; iz++)
    for (let ix = 0; ix < columns; ix++) {
      const p = { x: minX + (ix + 0.5) * size, z: minZ + (iz + 0.5) * size },
        h = habitat(p);
      cells.push(h);
      for (const s of species)
        if (
          s.layer === "cell" &&
          !s.behaviours.includes("travel") &&
          s.habitats.includes(h) &&
          clearWater(p, p, s.minDepthM ?? 1)
        )
          add(p, s, h);
    }
  for (const site of region.sites) {
    if (
      !inside(site.pos.x, site.pos.z) ||
      (site.placeId && !manifest.places.some((p) => p.id === site.placeId))
    )
      throw new Error("Invalid site " + site.id);
    for (const entry of site.species) {
      const s = species.find((s) => s.id === entry.speciesId);
      if (!s?.habitats.includes(site.habitat))
        throw new Error("Invalid site species " + entry.speciesId);
      add(siteAnchor(site, s), s, site.habitat, { siteId: site.id });
    }
  }
  for (const lane of region.lanes)
    for (const s of species) {
      if (
        !["cell", "zone"].includes(s.layer) ||
        region.excludedSpecies.includes(s.id) ||
        !s.behaviours.includes("travel") ||
        !s.habitats.includes(lane.habitat)
      )
        continue;
      for (let i = 1; i < lane.points.length; i++) {
        const a = lane.points[i - 1],
          b = lane.points[i],
          pieces = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 500);
        const point = (j) => ({
          x: Math.round(a.x + ((b.x - a.x) * j) / pieces),
          z: Math.round(a.z + ((b.z - a.z) * j) / pieces),
        });
        for (let j = 0; j < pieces; j++) {
          const p = point(j),
            to = point(j + 1);
          if (clearWater(p, to, s.minDepthM))
            add(p, s, lane.habitat, { laneId: lane.id, to });
        }
      }
    }
  return {
    regionId: region.regionId,
    revision: region.revision,
    origin: { x: minX, z: minZ },
    cellSizeM: size,
    columns,
    rows,
    cells,
    anchors,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = bake();
  writeFileSync(
    process.argv[2] ?? new URL("wildlife/lab-region-habitats.json", root),
    JSON.stringify(result, null, 2) + "\n",
  );
}
