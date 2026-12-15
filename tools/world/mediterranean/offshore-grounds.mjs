// Generate the Mediterranean offshore catalogue and sparse coastal reefs.
// Run from frontend: node ../tools/world/mediterranean/offshore-grounds.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";

const resolveFromFrontend = createRequire(
  new URL("../../../frontend/package.json", import.meta.url),
);
const { createServer } = await import(resolveFromFrontend.resolve("vite"));
const root = "../shared/data/world/mediterranean/";
const elevPath = "./apps/ocean-lab/src/atlas/elevation.bin";

const manifest = JSON.parse(readFileSync(root + "manifest.json", "utf8"));
const elevBytes = new Uint8Array(gunzipSync(readFileSync(elevPath)));
const east = 111320 * Math.cos((manifest.originLat * Math.PI) / 180);

function proj(lat, lon) {
  return {
    x: Math.round((lon - manifest.originLon) * east),
    z: Math.round((lat - manifest.originLat) * 111320),
  };
}

function etopoDepthM(x, z) {
  const u = Math.max(0, Math.min(2640, (manifest.originLon + 7 + x / east) * 60));
  const v = Math.max(0, Math.min(1080, (manifest.originLat - 29 + z / 111320) * 60));
  const i = Math.min(2639, Math.floor(u));
  const j = Math.min(1079, Math.floor(v));
  const val = elevBytes[j * 2641 + i];
  return val > 160 ? (val - 160) ** 2 : -((val / 2) ** 2);
}

// Curated Mediterranean offshore grounds spanning every sea basin.
// Coordinates are WGS84 (lat, lon); the generator verifies exact clearance against
// shore.bin and snaps shallow banks onto genuine ETOPO1 <= 40 m bathymetry.
const SEEDS = [
  // --- Open-sea pelagic shoals (hove-to, 1000–1800 m radius, feeding bouts) ---
  { id: "shoal-adriatic-mid", name: "Mid-Adriatic Tuna Drift", sea: "Adriatic Sea", kind: "shoal", lat: 43.35, lon: 15.10, radiusM: 1450 },
  { id: "shoal-adriatic-south", name: "South Adriatic Basin", sea: "Adriatic Sea", kind: "shoal", lat: 41.65, lon: 17.65, radiusM: 1650 },
  { id: "shoal-ligurian-trench", name: "Ligurian Trench", sea: "Ligurian Sea", kind: "shoal", lat: 43.82, lon: 8.75, radiusM: 1500 },
  { id: "shoal-corsican-deep", name: "Corsican Deep", sea: "Ligurian Sea", kind: "shoal", lat: 42.90, lon: 7.40, radiusM: 1600 },
  { id: "shoal-gulf-lion-canyon", name: "Gulf of Lion Canyon", sea: "Gulf of Lion", kind: "shoal", lat: 42.45, lon: 4.55, radiusM: 1550 },
  { id: "shoal-balearic-north", name: "Balearic Pelagic Run", sea: "Balearic Sea", kind: "shoal", lat: 40.55, lon: 2.85, radiusM: 1600 },
  { id: "shoal-balearic-south", name: "Cabrera Deep Shoal", sea: "Balearic Sea", kind: "shoal", lat: 38.55, lon: 2.75, radiusM: 1550 },
  { id: "shoal-alboran-gyre", name: "Alboran Gyre", sea: "Alboran Sea", kind: "shoal", lat: 36.05, lon: -3.25, radiusM: 1500 },
  { id: "shoal-alboran-east", name: "Cape Gata Tuna Drift", sea: "Alboran Sea", kind: "shoal", lat: 36.45, lon: -1.10, radiusM: 1450 },
  { id: "shoal-algerian-basin", name: "Algerian Basin Run", sea: "Balearic Sea", kind: "shoal", lat: 37.65, lon: 4.40, radiusM: 1800 },
  { id: "shoal-sardinian-west", name: "Sardinian Abyss", sea: "Balearic Sea", kind: "shoal", lat: 39.85, lon: 7.10, radiusM: 1700 },
  { id: "shoal-tyrrhenian-north", name: "Elba–Corsica Deep", sea: "Tyrrhenian Sea", kind: "shoal", lat: 41.70, lon: 10.75, radiusM: 1500 },
  { id: "shoal-tyrrhenian-central", name: "Central Tyrrhenian Shoal", sea: "Tyrrhenian Sea", kind: "shoal", lat: 40.10, lon: 12.60, radiusM: 1750 },
  { id: "shoal-aeolian-drift", name: "Aeolian Pelagic Drift", sea: "Tyrrhenian Sea", kind: "shoal", lat: 39.10, lon: 14.35, radiusM: 1450 },
  { id: "shoal-sardinian-channel", name: "Sardinian Channel", sea: "Strait of Sicily", kind: "shoal", lat: 38.05, lon: 9.75, radiusM: 1550 },
  { id: "shoal-sicily-strait", name: "Banco di Pantelleria", sea: "Strait of Sicily", kind: "shoal", lat: 36.55, lon: 12.85, radiusM: 1500 },
  { id: "shoal-malta-channel", name: "Malta Deep Run", sea: "Strait of Sicily", kind: "shoal", lat: 35.40, lon: 15.10, radiusM: 1650 },
  { id: "shoal-ionian-west", name: "Calabrian Trench", sea: "Ionian Sea", kind: "shoal", lat: 38.10, lon: 17.55, radiusM: 1700 },
  { id: "shoal-ionian-central", name: "Central Ionian Basin", sea: "Ionian Sea", kind: "shoal", lat: 36.85, lon: 19.45, radiusM: 1800 },
  { id: "shoal-sidra-deep", name: "Gulf of Sidra Drift", sea: "Gulf of Sidra", kind: "shoal", lat: 33.40, lon: 17.80, radiusM: 1750 },
  { id: "shoal-aegean-central", name: "Central Aegean Deep", sea: "Aegean Sea", kind: "shoal", lat: 38.45, lon: 25.35, radiusM: 1350 },
  { id: "shoal-cretan-sea", name: "Cretan Sea Shoal", sea: "Cretan Sea", kind: "shoal", lat: 35.95, lon: 24.80, radiusM: 1550 },
  { id: "shoal-karpathos-deep", name: "Rhodes–Karpathos Deep", sea: "Levantine Sea", kind: "shoal", lat: 35.45, lon: 28.45, radiusM: 1650 },
  { id: "shoal-levantine-west", name: "Libyan–Cretan Drift", sea: "Levantine Sea", kind: "shoal", lat: 33.60, lon: 25.60, radiusM: 1800 },
  { id: "shoal-cyprus-west", name: "Antalya–Cyprus Deep", sea: "Levantine Sea", kind: "shoal", lat: 35.75, lon: 31.35, radiusM: 1650 },
  { id: "shoal-levantine-east", name: "Levantine Tuna Basin", sea: "Levantine Sea", kind: "shoal", lat: 33.75, lon: 33.25, radiusM: 1750 },

  // --- Offshore shallow banks (anchorable, real ETOPO1 depth <= 40 m, 500–1050 m radius) ---
  { id: "bank-venice-shelf", name: "Venice–Istria Bank", sea: "Adriatic Sea", kind: "bank", lat: 45.22, lon: 12.88, radiusM: 950 },
  { id: "bank-trieste-shoal", name: "Grado Offshore Bank", sea: "Adriatic Sea", kind: "bank", lat: 45.55, lon: 13.18, radiusM: 750 },
  { id: "bank-po-shelf", name: "Po Delta Outer Bank", sea: "Adriatic Sea", kind: "bank", lat: 44.78, lon: 12.75, radiusM: 900 },
  { id: "bank-rimini-shelf", name: "Romagna Shallow Shelf", sea: "Adriatic Sea", kind: "bank", lat: 44.32, lon: 12.78, radiusM: 800 },
  { id: "bank-gargano-shelf", name: "Manfredonia Bank", sea: "Adriatic Sea", kind: "bank", lat: 41.52, lon: 16.25, radiusM: 750 },
  { id: "bank-gulf-lion-shelf", name: "Languedoc Offshore Bank", sea: "Gulf of Lion", kind: "bank", lat: 43.24, lon: 3.65, radiusM: 800 },
  { id: "bank-ebro-shelf", name: "Ebro Outer Shelf", sea: "Balearic Sea", kind: "bank", lat: 40.66, lon: 1.02, radiusM: 750 },
  { id: "bank-valencia-shelf", name: "Valencia Outer Bank", sea: "Balearic Sea", kind: "bank", lat: 39.28, lon: -0.08, radiusM: 700 },
  { id: "bank-adventure", name: "Adventure Bank", sea: "Strait of Sicily", kind: "bank", lat: 37.35, lon: 12.18, radiusM: 950 },
  { id: "bank-kerkennah", name: "Kerkennah Outer Bank", sea: "Strait of Sicily", kind: "bank", lat: 34.88, lon: 11.65, radiusM: 1050 },
  { id: "bank-gabes", name: "Gulf of Gabes Flats", sea: "Strait of Sicily", kind: "bank", lat: 34.12, lon: 10.82, radiusM: 1050 },
  { id: "bank-djerba-shelf", name: "Zarzis Shallow Bank", sea: "Strait of Sicily", kind: "bank", lat: 33.72, lon: 11.55, radiusM: 900 },
  { id: "bank-sirte-shelf", name: "Misrata Offshore Bank", sea: "Gulf of Sidra", kind: "bank", lat: 32.18, lon: 15.55, radiusM: 800 },
  { id: "bank-nile-west", name: "Rosetta Offshore Bank", sea: "Levantine Sea", kind: "bank", lat: 31.62, lon: 30.60, radiusM: 950 },
  { id: "bank-nile-east", name: "Damietta Outer Bank", sea: "Levantine Sea", kind: "bank", lat: 31.68, lon: 31.65, radiusM: 950 },
  { id: "bank-pelusium", name: "Port Said Shallow Bank", sea: "Levantine Sea", kind: "bank", lat: 31.42, lon: 32.68, radiusM: 850 },
  { id: "bank-thracian", name: "Thracian Offshore Bank", sea: "Aegean Sea", kind: "bank", lat: 40.78, lon: 25.18, radiusM: 700 },
  { id: "bank-thermaic", name: "Thermaic Shelf", sea: "Aegean Sea", kind: "bank", lat: 40.32, lon: 22.78, radiusM: 700 },
  { id: "bank-mersin-shelf", name: "Cilician Offshore Bank", sea: "Levantine Sea", kind: "bank", lat: 36.62, lon: 34.85, radiusM: 750 },

  // --- Pelagic trolling lanes (fish under way >= 2 kn, 850–1050 m half-width) ---
  { id: "lane-venice-istria", name: "Venice–Istria Trolling Run", sea: "Adriatic Sea", kind: "trolling-lane", lat1: 45.28, lon1: 12.68, lat2: 45.14, lon2: 13.06, radiusM: 900 },
  { id: "lane-adriatic-pelagic", name: "Dalmatian Crossing Run", sea: "Adriatic Sea", kind: "trolling-lane", lat1: 43.65, lon1: 14.35, lat2: 43.45, lon2: 14.80, radiusM: 950 },
  { id: "lane-otranto", name: "Strait of Otranto Run", sea: "Adriatic Sea", kind: "trolling-lane", lat1: 40.30, lon1: 18.80, lat2: 40.05, lon2: 18.92, radiusM: 950 },
  { id: "lane-ligurian-corsica", name: "Ligurian–Cap Corse Run", sea: "Ligurian Sea", kind: "trolling-lane", lat1: 43.65, lon1: 9.25, lat2: 43.35, lon2: 9.45, radiusM: 950 },
  { id: "lane-elba-channel", name: "Corsica–Elba Channel", sea: "Tyrrhenian Sea", kind: "trolling-lane", lat1: 42.65, lon1: 9.75, lat2: 42.35, lon2: 9.85, radiusM: 900 },
  { id: "lane-tyrrhenian-naples", name: "Ponza–Capri Pelagic Lane", sea: "Tyrrhenian Sea", kind: "trolling-lane", lat1: 40.82, lon1: 13.25, lat2: 40.55, lon2: 13.60, radiusM: 900 },
  { id: "lane-gulf-lion", name: "Marseille–Barcelona Run", sea: "Gulf of Lion", kind: "trolling-lane", lat1: 42.75, lon1: 4.10, lat2: 42.48, lon2: 3.78, radiusM: 1000 },
  { id: "lane-balearic-channel", name: "Ibiza–Mallorca Channel", sea: "Balearic Sea", kind: "trolling-lane", lat1: 39.25, lon1: 1.95, lat2: 39.42, lon2: 2.30, radiusM: 900 },
  { id: "lane-gibraltar-alboran", name: "Alboran Strait Run", sea: "Alboran Sea", kind: "trolling-lane", lat1: 36.12, lon1: -4.45, lat2: 36.06, lon2: -4.00, radiusM: 950 },
  { id: "lane-sardinia-tunisia", name: "Sardinia–Carthage Lane", sea: "Strait of Sicily", kind: "trolling-lane", lat1: 37.90, lon1: 9.20, lat2: 37.65, lon2: 9.55, radiusM: 1000 },
  { id: "lane-sicily-malta", name: "Syracuse–Valletta Run", sea: "Strait of Sicily", kind: "trolling-lane", lat1: 36.60, lon1: 15.10, lat2: 36.32, lon2: 14.92, radiusM: 950 },
  { id: "lane-ionian-crossing", name: "Ionian Pelagic Lane", sea: "Ionian Sea", kind: "trolling-lane", lat1: 37.55, lon1: 18.40, lat2: 37.35, lon2: 18.85, radiusM: 1050 },
  { id: "lane-kythira-crete", name: "Kythira–Crete Passage", sea: "Cretan Sea", kind: "trolling-lane", lat1: 35.95, lon1: 23.15, lat2: 35.72, lon2: 23.38, radiusM: 900 },
  { id: "lane-aegean-cyclades", name: "Piraeus–Cyclades Run", sea: "Aegean Sea", kind: "trolling-lane", lat1: 37.45, lon1: 24.10, lat2: 37.22, lon2: 24.42, radiusM: 850 },
  { id: "lane-rhodes-cyprus", name: "Rhodes–Cyprus Run", sea: "Levantine Sea", kind: "trolling-lane", lat1: 35.85, lon1: 29.80, lat2: 35.65, lon2: 30.25, radiusM: 1050 },
  { id: "lane-cyprus-levant", name: "Cyprus–Beirut Lane", sea: "Levantine Sea", kind: "trolling-lane", lat1: 34.45, lon1: 34.15, lat2: 34.25, lon2: 34.60, radiusM: 1000 },

  // --- Night lamp grounds (dusk-to-dawn hove-to sardine/anchovy grounds, 450–650 m radius) ---
  { id: "lamp-venice-gulf", name: "Chioggia Night Lamps", sea: "Adriatic Sea", kind: "lamp", lat: 45.14, lon: 12.56, radiusM: 520 },
  { id: "lamp-kotor-offshore", name: "Cattaro Night Lamps", sea: "Adriatic Sea", kind: "lamp", lat: 42.26, lon: 18.58, radiusM: 520 },
  { id: "lamp-cote-dazur", name: "Provence Night Lamps", sea: "Ligurian Sea", kind: "lamp", lat: 43.48, lon: 7.22, radiusM: 550 },
  { id: "lamp-costa-brava", name: "Catalan Night Lamps", sea: "Balearic Sea", kind: "lamp", lat: 41.32, lon: 2.38, radiusM: 550 },
  { id: "lamp-malaga-bay", name: "Malaga Night Lamps", sea: "Alboran Sea", kind: "lamp", lat: 36.56, lon: -4.25, radiusM: 520 },
  { id: "lamp-salerno-gulf", name: "Salerno Night Lamps", sea: "Tyrrhenian Sea", kind: "lamp", lat: 40.50, lon: 14.68, radiusM: 560 },
  { id: "lamp-palermo-gulf", name: "Palermo Night Lamps", sea: "Tyrrhenian Sea", kind: "lamp", lat: 38.24, lon: 13.48, radiusM: 550 },
  { id: "lamp-tunis-gulf", name: "Carthage Night Lamps", sea: "Strait of Sicily", kind: "lamp", lat: 36.96, lon: 10.52, radiusM: 580 },
  { id: "lamp-syracuse-offshore", name: "Syracuse Night Lamps", sea: "Ionian Sea", kind: "lamp", lat: 37.04, lon: 15.42, radiusM: 550 },
  { id: "lamp-saronic-outer", name: "Saronic Night Lamps", sea: "Aegean Sea", kind: "lamp", lat: 37.78, lon: 23.62, radiusM: 500 },
  { id: "lamp-heraklion-gulf", name: "Candia Night Lamps", sea: "Cretan Sea", kind: "lamp", lat: 35.46, lon: 25.18, radiusM: 560 },
  { id: "lamp-rhodes-east", name: "Rhodes Night Lamps", sea: "Levantine Sea", kind: "lamp", lat: 36.28, lon: 28.32, radiusM: 540 },
  { id: "lamp-antalya-gulf", name: "Antalya Night Lamps", sea: "Levantine Sea", kind: "lamp", lat: 36.70, lon: 30.88, radiusM: 600 },
  { id: "lamp-alexandria-offshore", name: "Pharos Night Lamps", sea: "Levantine Sea", kind: "lamp", lat: 31.36, lon: 29.88, radiusM: 560 },
];

const vite = await createServer({
  root: "apps/ocean-lab",
  server: { middlewareMode: true, hmr: false },
  optimizeDeps: { noDiscovery: true },
});

try {
  const { Coast, ports, distance, inChart } = await vite.ssrLoadModule("/src/atlas/geography.ts");
  const { Fairways } = await vite.ssrLoadModule("/src/atlas/navigation.ts");
  const unpack = (path) => {
    const b = gunzipSync(readFileSync(root + path + ".bin"));
    return new Int32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  };
  const coast = new Coast(unpack("shore"));
  const fairways = new Fairways(unpack("lanes"));

  function nearestPortId(p) {
    let best = ports[0];
    let bestD = Infinity;
    for (const port of ports) {
      const d = distance(p, port.town.approach);
      if (d < bestD) {
        bestD = d;
        best = port;
      }
    }
    return best.town.id;
  }

  // The same exact swept disc as route planning. A stationary sweep checks
  // the full circle, including islets between the old radial samples.
  function clearGround(a, b, radiusM) {
    return [a, b].every(({ x, z }) =>
      inChart(x - radiusM, z - radiusM) && inChart(x + radiusM, z + radiusM)
    ) && coast.clearLeg(a, b, radiusM);
  }

  function clearOpenDisc(p, radiusM, extraClearance = 150) {
    return clearGround(p, p, radiusM + extraClearance);
  }

  function findShallowBankSpots(seed) {
    const center = proj(seed.lat, seed.lon);
    const spots = [];
    // Search outward up to 35 km for genuine shallow ETOPO1 spots (8 m <= depth <= 38 m)
    // that are clear of land by at least radiusM + 120 m.
    const step = 1800;
    const candidates = [];
    for (let ring = 0; ring <= 18; ring++) {
      const r = ring * step;
      const n = ring === 0 ? 1 : Math.min(36, ring * 6);
      for (let j = 0; j < n; j++) {
        const angle = (j * 2 * Math.PI) / n + ring * 0.41;
        const p = {
          x: Math.round(center.x + Math.sin(angle) * r),
          z: Math.round(center.z + Math.cos(angle) * r),
        };
        const d = etopoDepthM(p.x, p.z);
        if (d >= 8 && d <= 38 && clearOpenDisc(p, seed.radiusM, 140)) {
          candidates.push({ ...p, depthM: d, dist: r });
        }
      }
      if (candidates.length >= 24) break;
    }
    candidates.sort((a, b) => a.dist - b.dist);
    for (const c of candidates) {
      if (spots.every((s) => distance(c, s) >= seed.radiusM * 2.2)) {
        spots.push(c);
        if (spots.length >= 3) break;
      }
    }
    return spots;
  }

  function findOpenSeaSpots(seed, count, minDepthM, maxDriftM) {
    const center = proj(seed.lat, seed.lon);
    const spots = [];
    const offsets = [
      { dx: 0, dz: 0 },
      { dx: maxDriftM, dz: Math.round(maxDriftM * 0.35) },
      { dx: -Math.round(maxDriftM * 0.75), dz: Math.round(maxDriftM * 0.8) },
      { dx: Math.round(maxDriftM * 0.25), dz: -maxDriftM },
      { dx: -maxDriftM, dz: -Math.round(maxDriftM * 0.4) },
      { dx: Math.round(maxDriftM * 0.7), dz: -Math.round(maxDriftM * 0.7) },
    ];
    for (const off of offsets) {
      const p = { x: center.x + off.dx, z: center.z + off.dz };
      const d = etopoDepthM(p.x, p.z);
      if (d >= minDepthM && clearOpenDisc(p, seed.radiusM, 160)) {
        spots.push({ x: p.x, z: p.z, depthM: d });
        if (spots.length >= count) break;
      }
    }
    return spots;
  }

  function verifyLane(seed) {
    const from = proj(seed.lat1, seed.lon1);
    const to = proj(seed.lat2, seed.lon2);
    const len = distance(from, to);
    if (len < 6000) throw new Error(`Lane too short: ${seed.id} (${len}m)`);
    if (!clearGround(from, to, seed.radiusM + 120)) return null;
    const mid = { x: Math.round((from.x + to.x) / 2), z: Math.round((from.z + to.z) / 2) };
    return { from, to, mid, depthM: Math.max(20, etopoDepthM(mid.x, mid.z)) };
  }

  const grounds = [];
  for (const seed of SEEDS) {
    if (seed.kind === "trolling-lane") {
      const lane = verifyLane(seed);
      if (!lane) throw new Error(`Trolling lane blocked by coast: ${seed.id}`);
      grounds.push({
        id: seed.id,
        name: seed.name,
        sea: seed.sea,
        kind: "trolling-lane",
        habitat: "open-sea",
        method: "troll",
        radiusM: seed.radiusM,
        depthM: lane.depthM,
        minUnits: 2,
        maxUnits: 5,
        boutMultiplier: 1.5,
        cueSpeciesId: "bluefin-tuna",
        nearestPort: nearestPortId(lane.mid),
        from: lane.from,
        to: lane.to,
      });
    } else if (seed.kind === "bank") {
      const spots = findShallowBankSpots(seed);
      if (spots.length < 1) throw new Error(`No shallow ETOPO1 water found for bank: ${seed.id}`);
      const depthM = Math.round(spots.reduce((s, p) => s + p.depthM, 0) / spots.length);
      grounds.push({
        id: seed.id,
        name: seed.name,
        sea: seed.sea,
        kind: "bank",
        habitat: "reef",
        method: "anchor",
        radiusM: seed.radiusM,
        depthM,
        minUnits: 3,
        maxUnits: 5,
        nearestPort: nearestPortId(spots[0]),
        spots: spots.map(({ x, z }) => ({ x, z })),
      });
    } else if (seed.kind === "shoal") {
      const spots = findOpenSeaSpots(seed, 3, 50, 9500);
      if (spots.length < 2) throw new Error(`No open deep water found for shoal: ${seed.id}`);
      const depthM = Math.round(spots.reduce((s, p) => s + p.depthM, 0) / spots.length);
      grounds.push({
        id: seed.id,
        name: seed.name,
        sea: seed.sea,
        kind: "shoal",
        habitat: "open-sea",
        method: "hove-to",
        radiusM: seed.radiusM,
        depthM,
        minUnits: 3,
        maxUnits: 6,
        boutMultiplier: 1.5,
        cueSpeciesId: "bluefin-tuna",
        nearestPort: nearestPortId(spots[0]),
        spots: spots.map(({ x, z }) => ({ x, z })),
      });
    } else if (seed.kind === "lamp") {
      const spots = findOpenSeaSpots(seed, 2, 16, 2600);
      if (spots.length < 1) throw new Error(`No clear water found for lamp ground: ${seed.id}`);
      const depthM = Math.round(spots.reduce((s, p) => s + p.depthM, 0) / spots.length);
      grounds.push({
        id: seed.id,
        name: seed.name,
        sea: seed.sea,
        kind: "lamp",
        habitat: "coast",
        method: "hove-to",
        radiusM: seed.radiusM,
        depthM,
        minUnits: 4,
        maxUnits: 7,
        nightOnly: true,
        nearestPort: nearestPortId(spots[0]),
        spots: spots.map(({ x, z }) => ({ x, z })),
      });
    }
  }

  const output = {
    version: 1,
    regionId: "mediterranean",
    coastalRadiusM: 220,
    boutWindowSec: 900,
    boutThreshold: 40,
    grounds,
  };

  const counts = {};
  for (const g of grounds) counts[g.kind] = (counts[g.kind] ?? 0) + 1;
  console.log("Generated Mediterranean offshore fishing grounds:", counts, "total=", grounds.length);

  // Keep the entire reef away from every town, including neighbouring quays
  // and their offshore approaches. Use the same soundings as offshore banks.
  const reefs = {};
  const selected = [];
  const radius = output.coastalRadiusM;
  const portsByRank = [...ports].sort((a, b) => a.town.rank - b.town.rank || a.town.id.localeCompare(b.town.id, "en"));
  const harbourPoints = ports.flatMap((p) => [p, p.town.pos, p.town.landing, p.town.approach]);
  const minClearance = 5000;
  const maxRange = 15000;
  for (const { town, headingRad } of portsByRank) {
    const start = town.approach;
    // Two reefs at opposite edges of their search rings still have 30 km between centres.
    if (selected.some((p) => distance(p, start) < 60000)) continue;
    const nearby = harbourPoints.filter((p) => distance(p, start) <= maxRange + minClearance + radius + 1);
    const spots = [];
    for (let r = 5500; r <= maxRange && spots.length < 3; r += 500) {
      for (let i = 0; i < 48 && spots.length < 3; i++) {
        // Start seaward, then spread alternatives by the golden angle.
        const angle = headingRad + Math.PI + i * 2.399963;
        const x = Math.round(start.x + r * Math.sin(angle));
        const z = Math.round(start.z + r * Math.cos(angle));
        const depthM = etopoDepthM(x, z);
        const p = { x, z, depthM };
        if (depthM < 9 || depthM > 36 || !inChart(x, z)) continue;
        if (nearby.some((q) => distance(p, q) < minClearance + radius)) continue;
        if (spots.some((q) => distance(p, q) < 1000)) continue;
        if (!clearOpenDisc(p, radius, 100)) continue;
        if (!fairways.plan(coast, start, p).stops) continue;
        spots.push(p);
      }
    }
    if (spots.length === 3) {
      selected.push(start);
      reefs[town.id] = spots;
    }
  }
  console.log("Generated coastal reefs:", selected.length);
  function save(file, value, indent) {
    const json = JSON.stringify(value, null, indent) + "\n";
    if (process.argv.includes("--check")) {
      if (readFileSync(root + file, "utf8") !== json) throw new Error("Regenerate " + file);
    } else writeFileSync(root + file, json);
  }
  save("fishing-grounds.json", output, 2);
  save("banks.json", reefs);
} finally {
  await vite.close();
}
