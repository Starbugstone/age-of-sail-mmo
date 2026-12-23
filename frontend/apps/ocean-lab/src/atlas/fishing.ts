import { scheduleHash, type Vec2 } from '@aos/contracts';
import type { NetReading } from '@aos/ships';
import type { FishGround } from '@aos/wildlife-view';
import banks from '@shared/data/world/mediterranean/banks.json';
import catalog from '@shared/data/world/mediterranean/fishing-grounds.json';
import { fishing } from '@shared/data/economy/lab-trade.json';
import { maxDepthM } from '@shared/data/sailing/anchor.json';
import { phrase, watchNumber } from './dialogue';
import { distance, ports } from './geography';
import { sunlight } from './sun';

export const FISHING_RADIUS_M = catalog.coastalRadiusM;
export const TROLL_MIN_SPEED_KN = 2;

export type GroundKind = 'shoal' | 'bank' | 'trolling-lane' | 'lamp' | 'reef';
export type FishingMethod = 'hove-to' | 'anchor' | 'troll';

export interface Bank extends Vec2 {
  id: string;
  name: string;
  sea: string;
  kind: GroundKind;
  method: FishingMethod;
  radiusM: number;
  depthM: number;
  minUnits: number;
  maxUnits: number;
  boutMultiplier: number;
  nightOnly: boolean;
  cueSpeciesId?: string;
  port: string;
  offshore: boolean;
  from?: Vec2;
  to?: Vec2;
}

export type BankWithRange = Bank & {
  range: number;
  inside: boolean;
  edgeRange: number;
};

type CatalogGround = (typeof catalog.grounds)[number];

const portNames = new Map(ports.map((p) => [p.town.id, p.town.name]));

let cachedDay = -1;
let cachedOffshore: Bank[] = [];
let cachedAll: Bank[] = [];

function buildGrounds(today: number) {
  const offshore: Bank[] = [];
  for (const raw of catalog.grounds as readonly CatalogGround[]) {
    if (raw.kind === 'trolling-lane' && 'from' in raw && 'to' in raw && raw.from && raw.to) {
      offshore.push({
        id: raw.id,
        name: raw.name,
        sea: raw.sea,
        kind: 'trolling-lane',
        method: 'troll',
        x: Math.round((raw.from.x + raw.to.x) / 2),
        z: Math.round((raw.from.z + raw.to.z) / 2),
        from: raw.from,
        to: raw.to,
        radiusM: raw.radiusM,
        depthM: raw.depthM,
        minUnits: raw.minUnits,
        maxUnits: raw.maxUnits,
        boutMultiplier: 'boutMultiplier' in raw && typeof raw.boutMultiplier === 'number' ? raw.boutMultiplier : 1,
        nightOnly: false,
        cueSpeciesId: 'cueSpeciesId' in raw ? raw.cueSpeciesId : undefined,
        port: raw.nearestPort,
        offshore: true,
      });
      continue;
    }
    if (!('spots' in raw) || !raw.spots?.length) continue;
    const spot = raw.spots[today % raw.spots.length]!;
    offshore.push({
      id: raw.id,
      name: raw.name,
      sea: raw.sea,
      kind: raw.kind as GroundKind,
      method: raw.method as FishingMethod,
      x: spot.x,
      z: spot.z,
      radiusM: raw.radiusM,
      depthM: raw.depthM,
      minUnits: raw.minUnits,
      maxUnits: raw.maxUnits,
      boutMultiplier: 'boutMultiplier' in raw && typeof raw.boutMultiplier === 'number' ? raw.boutMultiplier : 1,
      nightOnly: 'nightOnly' in raw ? Boolean(raw.nightOnly) : false,
      cueSpeciesId: 'cueSpeciesId' in raw ? raw.cueSpeciesId : undefined,
      port: raw.nearestPort,
      offshore: true,
    });
  }
  const coastal: Bank[] = Object.entries(banks).map(([port, points]) => {
    const p = points[today % points.length]!;
    const town = portNames.get(port);
    return {
      id: `coastal:${port}`,
      name: town ? `${town} Reef` : 'Coastal Reef',
      sea: seaBasinAt(p),
      kind: 'reef',
      method: 'anchor',
      x: p.x,
      z: p.z,
      radiusM: FISHING_RADIUS_M,
      depthM: p.depthM,
      minUnits: 2,
      maxUnits: 4,
      boutMultiplier: 1,
      nightOnly: false,
      port,
      offshore: false,
    };
  });
  return { offshore, all: [...offshore, ...coastal] };
}

function ensureDay(ms: number): number {
  const today = Math.floor(ms / 86400000);
  if (today !== cachedDay) {
    cachedDay = today;
    const grounds = buildGrounds(today);
    cachedOffshore = grounds.offshore;
    cachedAll = grounds.all;
  }
  return today;
}

export function offshoreGrounds(ms: number): readonly Bank[] {
  ensureDay(ms);
  return cachedOffshore;
}

export function fishingGrounds(ms: number): readonly Bank[] {
  ensureDay(ms);
  return cachedAll;
}

/** Closest point on a ground (either its centre or the nearest point along a trolling lane). */
export function closestPointOnGround(ground: Pick<Bank, 'x' | 'z' | 'kind' | 'from' | 'to'>, pos: Vec2): Vec2 {
  if (ground.kind === 'trolling-lane' && ground.from && ground.to) {
    const dx = ground.to.x - ground.from.x;
    const dz = ground.to.z - ground.from.z;
    const len2 = dx * dx + dz * dz;
    const t =
      len2 > 0 ? Math.max(0, Math.min(1, ((pos.x - ground.from.x) * dx + (pos.z - ground.from.z) * dz) / len2)) : 0;
    return { x: ground.from.x + t * dx, z: ground.from.z + t * dz };
  }
  return { x: ground.x, z: ground.z };
}

export function distanceToGround(ground: Pick<Bank, 'x' | 'z' | 'kind' | 'from' | 'to'>, pos: Vec2): number {
  const closest = ground.kind === 'trolling-lane' ? closestPointOnGround(ground, pos) : ground;
  return Math.hypot(pos.x - closest.x, pos.z - closest.z);
}

/** Active ground containing `pos`, preferring offshore grounds over coastal reefs. */
export function groundAt(pos: Vec2, ms: number): Bank | null {
  for (const g of fishingGrounds(ms)) {
    if (distanceToGround(g, pos) <= g.radiusM) return g;
  }
  return null;
}

/** Match the server's bow check, including where a trolling lane crosses a bank. */
function shallowBankAt(pos: Vec2, ms: number): Bank | null {
  for (const g of fishingGrounds(ms)) {
    if (g.method === 'anchor' && g.depthM > 0 && g.depthM <= maxDepthM && distanceToGround(g, pos) <= g.radiusM)
      return g;
  }
  return null;
}

export function onShallowBank(pos: Vec2, ms: number): boolean {
  return shallowBankAt(pos, ms) !== null;
}

/** Only today's charted shelves override the coast model's deep-water floor at the bow. */
export function anchorElevation(base: number, pos: Vec2, ms: number): number {
  if (base >= -maxDepthM) return base;
  const ground = shallowBankAt(pos, ms);
  return ground ? -ground.depthM : base;
}

export function nearestBank(pos: Vec2, ms: number): BankWithRange {
  const all = fishingGrounds(ms);
  let best = all[0]!;
  let bestEdge = Infinity;
  let bestDist = Infinity;
  for (const g of all) {
    const d = distanceToGround(g, pos);
    const edge = Math.max(0, d - g.radiusM);
    if (edge < bestEdge || (edge === bestEdge && d < bestDist)) {
      best = g;
      bestEdge = edge;
      bestDist = d;
    }
  }
  return { ...best, range: bestDist, inside: bestDist <= best.radiusM, edgeRange: bestEdge };
}

export function nearestOffshoreGround(pos: Vec2, ms: number): BankWithRange {
  const all = offshoreGrounds(ms);
  let best = all[0]!;
  let bestEdge = Infinity;
  let bestDist = Infinity;
  for (const g of all) {
    const d = distanceToGround(g, pos);
    const edge = Math.max(0, d - g.radiusM);
    if (edge < bestEdge || (edge === bestEdge && d < bestDist)) {
      best = g;
      bestEdge = edge;
      bestDist = d;
    }
  }
  return { ...best, range: bestDist, inside: bestDist <= best.radiusM, edgeRange: bestEdge };
}

/** Unsigned 32-bit FNV-1a, matched bit-for-bit by PHP MovementData::fnv1a32. */
export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h;
}

/** Shared deterministic feeding bout: matches PHP MovementData::feedingBout. */
export function feedingBout(ground: Pick<Bank, 'id' | 'x' | 'z' | 'boutMultiplier'>, ms: number): boolean {
  if (ground.boutMultiplier <= 1) return false;
  if (sunlight(ms, ground).elevationDeg < -6) return false;
  const win = Math.floor(ms / (catalog.boutWindowSec * 1000));
  return fnv1a32(`aos/med-bout/v1/${ground.id}/${win}`) % 100 < catalog.boutThreshold;
}

/** Shared dusk-to-dawn check for night lamp grounds: matches PHP MovementData::isLampOpen. */
export function isLampOpen(ground: Pick<Bank, 'x' | 'z' | 'nightOnly'>, ms: number): boolean {
  return !ground.nightOnly || sunlight(ms, ground).elevationDeg <= 6;
}

/**
 * Cache a window of fixed schools around the viewer. The ship can travel 320 m
 * before refreshing, fish show to 420 m, and the rest allows for their turns.
 * World cell coordinates own both the patch position and the animation seed.
 */
function offshorePatches(bank: Bank, id: string, origin: Vec2, focus: Vec2, reef: boolean) {
  const spacing = reef ? 32 : 40;
  const reach = reef ? 9 : 14;
  const span = Math.ceil(800 / spacing);
  const cx = Math.floor(focus.x / spacing);
  const cz = Math.floor(focus.z / spacing);
  const patches = [];
  for (let j = cz - span; j <= cz + span; j++) {
    for (let i = cx - span; i <= cx + span; i++) {
      const seed = scheduleHash(`${id}/${i}/${j}`);
      const x = (i + 0.2 + 0.6 * ((seed & 65535) / 65536)) * spacing;
      const z = (j + 0.2 + 0.6 * ((seed >>> 16) / 65536)) * spacing;
      if (distanceToGround(bank, { x, z }) + reach + 3 > bank.radiusM) continue;
      patches.push({ seed, reach, x: x - origin.x, z: z - origin.z });
    }
  }
  return patches;
}

/** Nearby resident fish grounds in local scene coordinates around `origin`. */
export function nearbyFishGrounds(origin: Vec2, ms: number, rangeM = 12000, focus: Vec2 = origin): FishGround[] {
  const today = ensureDay(ms);
  const local: FishGround[] = [];
  for (const bank of cachedAll) {
    const gap = distanceToGround(bank, focus) - bank.radiusM;
    if (gap > rangeM || (bank.offshore && gap > 800)) continue;
    const isSchool = bank.kind === 'bank' || bank.kind === 'lamp';
    const id = `${bank.offshore ? bank.id : bank.port}:${today}`;
    const ground: FishGround = {
      id,
      speciesId: isSchool ? 'reef-fish' : 'bluefin-tuna',
      form: isSchool ? 'school' : 'pelagic',
      centre: { x: bank.x - origin.x, z: bank.z - origin.z },
      radiusM: bank.radiusM + (bank.from && bank.to ? Math.max(distance(bank, bank.from), distance(bank, bank.to)) : 0),
    };
    if (bank.offshore) {
      const patches = offshorePatches(bank, id, origin, focus, isSchool);
      if (patches.length) local.push({ ...ground, patches });
    } else local.push(ground);
  }
  return local;
}

export function netState(cast: number | null, ready: number | null, ms: number, bout = false): NetReading {
  if (cast === null) return { kind: ready && ms < ready ? 'cooldown' : 'idle' };
  const elapsedSec = Math.max(0, (ms - cast) / 1000);
  return {
    kind: 'out',
    id: cast,
    elapsedSec,
    readyInSec: Math.max(0, fishing.minCastSec - elapsedSec),
    fullInSec: Math.max(0, fishing.maxCastSec - elapsedSec),
    bout,
  };
}

export function catchSize(
  elapsedSec: number,
  ground?: Pick<Bank, 'minUnits' | 'maxUnits' | 'boutMultiplier'>,
  bout = false,
): number {
  const { minCastSec, maxCastSec } = fishing;
  if (elapsedSec < minCastSec) return 0;
  const spec = ground && typeof ground === 'object' ? ground : undefined;
  const minUnits = spec?.minUnits ?? 2;
  const maxUnits = spec?.maxUnits ?? 4;
  const mult = spec?.boutMultiplier ?? 1;
  const activeBout = typeof bout === 'boolean' && bout;
  const span = Math.max(1, maxCastSec - minCastSec);
  const dt = Math.max(0, Math.min(span, Math.floor(elapsedSec - minCastSec)));
  const base = minUnits + Math.floor(((maxUnits - minUnits) * dt) / span);
  return activeBout && mult > 1 ? Math.floor((base * Math.round(mult * 100)) / 100) : base;
}

export const dryingMs = fishing.cooldownSec * 1000;

export function groundKindLabel(kind: GroundKind): string {
  switch (kind) {
    case 'shoal':
      return 'Open-sea shoal';
    case 'bank':
      return 'Shallow bank';
    case 'trolling-lane':
      return 'Trolling lane';
    case 'lamp':
      return 'Night lamp ground';
    case 'reef':
      return 'Coastal reef';
  }
}

export function groundMethodHint(bank: Pick<Bank, 'kind' | 'method' | 'nightOnly' | 'depthM'>): string {
  if (bank.kind === 'trolling-lane') return 'Trail lines under way (2+ kn)';
  if (bank.kind === 'lamp') return 'Hove-to from dusk to dawn';
  if (bank.method === 'hove-to') return 'Furl sails below 1 kn (no anchor needed)';
  return `Anchor in ${bank.depthM} m water`;
}

/** Human-readable Mediterranean sea basin name for any chart point. */
export function seaBasinAt(pos: Vec2): string {
  const lat = 38 + pos.z / 111320;
  const lon = 15 + pos.x / (111320 * Math.cos((38 * Math.PI) / 180));
  if (lon < -0.5 && lat < 37.5) return 'Alboran Sea';
  if (lon >= 1.5 && lon <= 6.2 && lat >= 41.8) return 'Gulf of Lion';
  if (lon < 8.5 && lat < 42.6) return 'Balearic Sea';
  if (lon >= 6.2 && lon <= 10.6 && lat >= 42.6) return 'Ligurian Sea';
  if (lon >= 12.0 && lon <= 20.0 && lat >= 40.2) return 'Adriatic Sea';
  if (lon >= 8.5 && lon <= 16.0 && lat >= 38.0 && lat < 42.6) return 'Tyrrhenian Sea';
  if (lon >= 8.5 && lon <= 16.0 && lat < 38.0 && lat >= 33.2) return 'Strait of Sicily';
  if (lon >= 11.5 && lon <= 21.5 && lat < 34.5) return 'Gulf of Sidra';
  if (lon >= 15.0 && lon <= 22.8 && lat >= 34.5 && lat < 40.2) return 'Ionian Sea';
  if (lon >= 26.2 && lon <= 29.8 && lat >= 40.3 && lat <= 41.2) return 'Sea of Marmara';
  if (lon >= 22.4 && lon <= 28.2 && lat >= 36.4) return 'Aegean Sea';
  if (lon >= 22.8 && lon <= 27.2 && lat >= 34.6 && lat < 36.4) return 'Cretan Sea';
  if (lon >= 26.0) return 'Levantine Sea';
  return 'Mediterranean Sea';
}

function compassDirection(from: Vec2, to: Vec2): string {
  const deg = ((((Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI) % 360) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  return dirs[Math.round(deg / 45) % 8]!;
}

/** Local tavern sea & fishing rumour pointing captains to real offshore waters. */
export function tavernSeaTip(pos: Vec2, ms: number, visit = 0): string {
  const g = nearestOffshoreGround(pos, ms);
  const nm = (g.range / 1852).toFixed(g.range < 18520 ? 1 : 0);
  const dir = compassDirection(pos, closestPointOnGround(g, pos));
  const mark = `${g.name} (${nm} nm ${dir}${g.kind === 'shoal' ? ', ' + g.sea : ''})`;
  const seed = fnv1a32(`${pos.x}/${pos.z}/${g.id}`) + watchNumber(ms) + visit;
  if (g.kind === 'trolling-lane') {
    const tip = phrase(seed, [
      `“For swordfish I’d try the ${mark}. Trail your lines at ${TROLL_MIN_SPEED_KN} knots or more.`,
      `“Keep at least ${TROLL_MIN_SPEED_KN} knots on the log and trail a line along the ${mark} for swordfish.`,
      `“See the ${mark} on your chart? That’s swordfish water. Trail lines at ${TROLL_MIN_SPEED_KN} knots or more.`,
    ]);
    return tip + (feedingBout(g, ms) ? ' Birds are working the water there now.”' : '”');
  }
  if (g.kind === 'shoal') {
    const lead = phrase(seed, [
      `I’d set my nets for tuna on the ${mark}.`,
      `For bluefin, try the ${mark}.`,
      `Know the ${mark}? That’s where we fish for tuna.`,
    ]);
    const bout = feedingBout(g, ms) ? ' The water’s boiling with them now.' : '';
    return `“${lead}${bout} Furl sails and stow the oars. Heave to below 1 kn, no anchor needed.”`;
  }
  if (g.kind === 'bank') {
    return phrase(seed, [
      `“My lead line reads ${g.depthM} m on the ${mark}. Drop anchor there for sea bream.”`,
      `“For sea bream, anchor in ${g.depthM} m on the ${mark}. That’s where I’d set my nets.”`,
      `“Try the ${mark}. We sound ${g.depthM} m over the bank. Anchor before you fish.”`,
    ]);
  }
  const light = isLampOpen(g, ms) ? 'You can fish there now, until dawn.' : 'Wait for dusk and fish until dawn.';
  return phrase(seed, [
    `“Heave to by the ${mark} for Shrieking Eels. ${light}”`,
    `“The eel boats work the ${mark}. ${light} Heave to before you set the net.”`,
    `“After Shrieking Eels? Heave to at the ${mark}. ${light}”`,
  ]);
}

// Replaying markets must never replace today's chart or a player's active cast.
const tripMarks = new Map<number, Map<string, Bank>>();
export function departureMark(id: string, index: number) {
  let marks = tripMarks.get(index);
  if (!marks) {
    marks = new Map(buildGrounds(index).all.map((g) => [g.id, g]));
    tripMarks.set(index, marks);
  }
  return marks.get(id);
}
