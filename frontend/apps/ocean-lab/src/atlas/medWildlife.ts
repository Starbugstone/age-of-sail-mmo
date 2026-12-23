import {
  scheduleHash,
  wildlifePosition,
  type DayPhase,
  type SeaStateId,
  type Season,
  type Vec2,
  type WildlifeConditions,
  type WildlifeEvent,
  type WildlifeSpeciesDefinition,
} from '@aos/contracts';
import roster from '@shared/data/wildlife/species.json';
import weatherDefaults from '@shared/data/ocean/weather.json';
import { distanceToGround, feedingBout, offshoreGrounds, seaBasinAt } from './fishing';
import type { Coast } from './geography';

const speciesMap = new Map<string, WildlifeSpeciesDefinition>(
  (roster.species as WildlifeSpeciesDefinition[]).map((s) => [s.id, s]),
);

const CELL_M = 2400;
const ZONE_M = 9600;
/** Nobody knows a creature from beyond the cells searched around the ship. */
const farthestM = 2600;
const CELL_WINDOW_SEC = 900;
const RAFT_CELL_M = 700;
const RAFT_WINDOW_SEC = 1800;
const ZONE_WINDOW_SEC = 1800;

export function seasonAt(utcMs: number): Season {
  const month = new Date(utcMs).getUTCMonth(); // 0..11
  if (month >= 2 && month <= 4) return 'spring';
  if (month >= 5 && month <= 7) return 'summer';
  if (month >= 8 && month <= 10) return 'autumn';
  return 'winter';
}

export function dayPhaseFromHour(hour: number): DayPhase {
  if (hour >= 5 && hour < 7) return 'dawn';
  if (hour >= 7 && hour < 18) return 'day';
  if (hour >= 18 && hour < 20) return 'dusk';
  return 'night';
}

export function wildlifeConditions(utcMs: number, seaState: SeaStateId, sunHour: number): WildlifeConditions {
  return {
    seaState,
    visibilityM: weatherDefaults.presets[seaState].visibilityM,
    season: seasonAt(utcMs),
    dayPhase: dayPhaseFromHour(sunHour),
  };
}

function speciesAllows(id: string, cond: WildlifeConditions): WildlifeSpeciesDefinition | null {
  const s = speciesMap.get(id);
  if (!s) return null;
  if (!s.when.seaStates.includes(cond.seaState)) return null;
  if (!s.when.dayPhases.includes(cond.dayPhase)) return null;
  // Allow all-season encounters for open-sea variety if seasonal list matches OR fallback for summer/winter pelagic staples
  if (
    !s.when.seasons.includes(cond.season) &&
    id !== 'bluefin-tuna' &&
    id !== 'fin-whale' &&
    id !== 'scopolis-shearwater'
  )
    return null;
  return s;
}

function pickFrom(ids: readonly string[], roll: number, cond: WildlifeConditions): WildlifeSpeciesDefinition | null {
  const allowed: WildlifeSpeciesDefinition[] = [];
  for (const id of ids) {
    const s = speciesAllows(id, cond);
    if (s) allowed.push(s);
  }
  if (!allowed.length) return null;
  return allowed[roll % allowed.length]!;
}

/**
 * Deterministic Mediterranean wildlife events around `shipPos`, returned in local scene coordinates
 * (shifted by `-origin`) so `@aos/wildlife-view` renders them cleanly across floating-origin shifts.
 */
export function mediterraneanWildlifeEvents(
  world: Coast,
  shipPos: Vec2,
  origin: Vec2,
  utcSec: number,
  cond: WildlifeConditions,
  /** How far a naturalist sees, in percent of the usual distance. */
  percent = 100,
): WildlifeEvent[] {
  if (cond.seaState === 'storm') return [];
  const events: WildlifeEvent[] = [];
  const ms = Math.floor(utcSec * 1000);
  const visScale = (Math.min(1, cond.visibilityM / weatherDefaults.presets.calm.visibilityM) * percent) / 100;

  // 1. Honest fishing-ground tuna boils (active iff feedingBout(ground, ms) is true).
  const tunaDef = speciesAllows('bluefin-tuna', cond);
  if (tunaDef) {
    const boutWin = Math.floor(utcSec / 900);
    for (const g of offshoreGrounds(ms)) {
      if (g.cueSpeciesId !== 'bluefin-tuna') continue;
      if (distanceToGround(g, shipPos) > g.radiusM + farthestM) continue;
      if (!feedingBout(g, ms)) continue;
      // Fixed feeding sites from the middle out to both ends of a long lane.
      // Passing ships only affect visibility. Motion adds the same slow drift for everyone.
      const dx = g.from && g.to ? g.to.x - g.from.x : 0;
      const dz = g.from && g.to ? g.to.z - g.from.z : 0;
      const half = Math.ceil(Math.hypot(dx, dz) / (2 * 1900));
      for (let i = -half; i <= half; i++) {
        const key = `med/boil/${g.id}/${boutWin}` + (i ? `/${i}` : '');
        const h = scheduleHash(key);
        const angle = ((h % 360) * Math.PI) / 180;
        const offsetR = Math.min(g.radiusM * 0.42, 70 + ((h >>> 8) % 110));
        const t = half ? i / (2 * half) : 0;
        const bx = g.x + t * dx + Math.sin(angle) * offsetR;
        const bz = g.z + t * dz + Math.cos(angle) * offsetR;
        if (Math.hypot(bx - shipPos.x, bz - shipPos.z) > tunaDef.sightingRadiusM * visScale) continue;
        const start = boutWin * 900;
        events.push({
          key,
          speciesId: 'bluefin-tuna',
          layer: 'site',
          siteId: g.id,
          startUtcSec: start,
          endUtcSec: start + 900,
          count: 35 + (h % 35),
          track: { kind: 'loiter', centre: { x: bx - origin.x, z: bz - origin.z }, radiusM: 0, periodSec: 0 },
        });
      }
    }
  }

  // 2. Procedural 2.4 km cells for dolphins, shearwaters, gulls, sharks, sunfish, turtles & gannets.
  const cx0 = Math.floor((shipPos.x - 2600) / CELL_M);
  const cx1 = Math.floor((shipPos.x + 2600) / CELL_M);
  const cz0 = Math.floor((shipPos.z - 2600) / CELL_M);
  const cz1 = Math.floor((shipPos.z + 2600) / CELL_M);
  const win = Math.floor(utcSec / CELL_WINDOW_SEC);
  const openSpecies = [
    'striped-dolphin',
    'striped-dolphin',
    'scopolis-shearwater',
    'scopolis-shearwater',
    'ocean-sunfish',
    'loggerhead-turtle',
    'blue-shark',
    'northern-gannet',
  ];
  const coastSpecies = ['bottlenose-dolphin', 'yellow-legged-gull', 'common-tern', 'scopolis-shearwater'];

  for (let cz = cz0; cz <= cz1; cz++) {
    for (let cx = cx0; cx <= cx1; cx++) {
      const key = `med/cell/${cx}/${cz}/${win}`;
      const draw = (n: number) => scheduleHash(`${key}/${n}`);
      // ~55% of water cells hold an active wildlife event in any 15-minute window
      if (draw(0) % 100 >= 55) continue;
      const ax = (cx + 0.18 + (draw(1) % 64) / 100) * CELL_M;
      const az = (cz + 0.18 + (draw(2) % 64) / 100) * CELL_M;
      if (world.onLand(ax, az)) continue;
      const sd = world.signedDistance(ax, az);
      if (sd > -140) continue; // too close to shore / land
      const isOpen = sd <= -420;
      const sp = pickFrom(isOpen ? openSpecies : coastSpecies, draw(3), cond);
      if (!sp) continue;
      const start = win * CELL_WINDOW_SEC + (draw(4) % 240);
      const dur = sp.durationSec
        ? sp.durationSec.min + (draw(5) % (sp.durationSec.max - sp.durationSec.min + 1))
        : CELL_WINDOW_SEC;
      const end = Math.min(start + dur, (win + 1) * CELL_WINDOW_SEC + 120);
      if (utcSec < start || utcSec >= end) continue;
      const count = sp.group.min + (draw(6) % Math.max(1, sp.group.max - sp.group.min + 1));
      const bearing = ((draw(7) % 360) * Math.PI) / 180;
      const travelM = sp.id.includes('dolphin') || sp.id.includes('shearwater') ? 900 : 320;
      const tx = ax + Math.sin(bearing) * travelM;
      const tz = az + Math.cos(bearing) * travelM;
      const track: WildlifeEvent['track'] = !world.onLand(tx, tz)
        ? {
            kind: 'lane',
            laneId: `${cx}:${cz}`,
            from: { x: ax - origin.x, z: az - origin.z },
            to: { x: tx - origin.x, z: tz - origin.z },
            startM: 0,
            direction: 1,
            speedMs: travelM / Math.max(60, end - start),
          }
        : { kind: 'loiter', centre: { x: ax - origin.x, z: az - origin.z }, radiusM: 80, periodSec: 90 };
      const event: WildlifeEvent = {
        key,
        speciesId: sp.id,
        layer: 'cell',
        startUtcSec: start,
        endUtcSec: end,
        count,
        track,
      };
      const pos = { x: 0, z: 0, headingRad: 0 };
      wildlifePosition(event, utcSec, pos);
      const dist = Math.hypot(pos.x + origin.x - shipPos.x, pos.z + origin.z - shipPos.z);
      if (dist <= sp.sightingRadiusM * visScale) events.push(event);
    }
  }

  // 2b. Gulls resting on the water: scenery that lifts off as a ship comes by. Not a sign of fish.
  const raftDef = speciesAllows('yellow-legged-gull', cond);
  if (raftDef) {
    const window = Math.floor(utcSec / RAFT_WINDOW_SEC);
    const reach = 1000 * visScale;
    for (let cz = Math.floor((shipPos.z - reach) / RAFT_CELL_M); cz * RAFT_CELL_M <= shipPos.z + reach; cz++)
      for (let cx = Math.floor((shipPos.x - reach) / RAFT_CELL_M); cx * RAFT_CELL_M <= shipPos.x + reach; cx++) {
        const key = `med/raft/${cx}/${cz}/${window}`;
        const h = scheduleHash(key);
        if (h % 100 >= 60) continue;
        const x = (cx + 0.1 + ((h >>> 8) % 80) / 100) * RAFT_CELL_M;
        const z = (cz + 0.1 + ((h >>> 16) % 80) / 100) * RAFT_CELL_M;
        if (Math.hypot(x - shipPos.x, z - shipPos.z) > reach || world.signedDistance(x, z) > -90) continue;
        events.push({
          key,
          speciesId: raftDef.id,
          layer: 'cell',
          flock: 'raft',
          startUtcSec: window * RAFT_WINDOW_SEC,
          endUtcSec: (window + 1) * RAFT_WINDOW_SEC,
          count: 12 + ((h >>> 4) % 15),
          track: { kind: 'loiter', centre: { x: x - origin.x, z: z - origin.z }, radiusM: 0, periodSec: 0 },
        });
      }
  }

  // 3. Rare open-sea whale zones (9.6 km cells, visible up to 3 km away!).
  const zx0 = Math.floor((shipPos.x - 3200) / ZONE_M);
  const zx1 = Math.floor((shipPos.x + 3200) / ZONE_M);
  const zz0 = Math.floor((shipPos.z - 3200) / ZONE_M);
  const zz1 = Math.floor((shipPos.z + 3200) / ZONE_M);
  const zWin = Math.floor(utcSec / ZONE_WINDOW_SEC);
  for (let zz = zz0; zz <= zz1; zz++) {
    for (let zx = zx0; zx <= zx1; zx++) {
      const key = `med/zone/${zx}/${zz}/${zWin}`;
      const draw = (n: number) => scheduleHash(`${key}/${n}`);
      if (draw(0) % 100 >= 28) continue;
      const ax = (zx + 0.25 + (draw(1) % 50) / 100) * ZONE_M;
      const az = (zz + 0.25 + (draw(2) % 50) / 100) * ZONE_M;
      if (world.onLand(ax, az) || world.signedDistance(ax, az) > -480) continue;
      const sp = pickFrom(['fin-whale', 'sperm-whale'], draw(3), cond);
      if (!sp) continue;
      const start = zWin * ZONE_WINDOW_SEC + (draw(4) % 400);
      const dur = sp.durationSec ? sp.durationSec.min + (draw(5) % (sp.durationSec.max - sp.durationSec.min + 1)) : 360;
      const end = start + dur;
      if (utcSec < start || utcSec >= end) continue;
      const count = sp.group.min + (draw(6) % Math.max(1, sp.group.max - sp.group.min + 1));
      const event: WildlifeEvent = {
        key,
        speciesId: sp.id,
        layer: 'zone',
        startUtcSec: start,
        endUtcSec: end,
        count,
        track: { kind: 'loiter', centre: { x: ax - origin.x, z: az - origin.z }, radiusM: 180, periodSec: 180 },
      };
      const dist = Math.hypot(ax - shipPos.x, az - shipPos.z);
      if (dist <= sp.sightingRadiusM * visScale) events.push(event);
    }
  }

  return events.sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** The gulls over fishing boats that lie to their nets: they are where the fish are. */
export function gullsOverNets(
  boats: readonly { trip: { cast: number; landing: number; leg: number }; actorId: number; path: readonly Vec2[] }[],
  origin: Vec2,
  utcSec: number,
  cond: WildlifeConditions,
): WildlifeEvent[] {
  const gulls = cond.seaState === 'storm' ? null : speciesAllows('yellow-legged-gull', cond);
  if (!gulls) return [];
  const events: WildlifeEvent[] = [];
  for (const { trip, actorId, path } of boats) {
    const startUtcSec = trip.cast / 1000,
      endUtcSec = (trip.landing - trip.leg) / 1000;
    if (utcSec < startUtcSec || utcSec >= endUtcSec) continue;
    const mark = path[path.length - 1]!;
    const key = `med/nets/${-actorId}/${trip.cast}`;
    events.push({
      key,
      speciesId: gulls.id,
      layer: 'cell',
      flock: 'boat',
      startUtcSec,
      endUtcSec,
      count: 7 + (scheduleHash(key) % 5),
      track: { kind: 'loiter', centre: { x: mark.x - origin.x, z: mark.z - origin.z }, radiusM: 0, periodSec: 0 },
    });
  }
  return events;
}

export interface SeaSighting {
  speciesId: string;
  name: string;
  sea: string;
  count: number;
  lastSeenMs: number;
}

export interface WildlifeNotice {
  text: string;
  speciesId: string;
  atMs: number;
}

function relativeSide(shipHeadingRad: number, bearingRad: number): string {
  let diff = ((bearingRad - shipHeadingRad + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (diff < -Math.PI) diff += 2 * Math.PI;
  const deg = (diff * 180) / Math.PI;
  const abs = Math.abs(deg);
  if (abs <= 22) return 'dead ahead';
  if (abs >= 158) return 'astern';
  const side = deg > 0 ? 'starboard' : 'port';
  if (abs <= 65) return `off the ${side} bow`;
  if (abs <= 115) return `to ${side}`;
  return `off the ${side} quarter`;
}

export function createSeaSightings(initial: readonly SeaSighting[] = []) {
  const log = new Map<string, SeaSighting>(initial.map((s) => [s.speciesId, { ...s }]));
  const seenKeys = new Set<string>();
  const speciesCooldown = new Map<string, number>();
  let lastNoticeMs = -Infinity;
  let latestNotice: WildlifeNotice | null = null;
  const pos = { x: 0, z: 0, headingRad: 0 };

  return {
    observe(
      events: readonly WildlifeEvent[],
      shipWorldPos: Vec2,
      shipHeadingRad: number,
      origin: Vec2,
      utcSec: number,
      percent = 100,
    ): { notice: WildlifeNotice | null; changed: boolean } {
      const nowMs = Math.floor(utcSec * 1000);
      let changed = false;
      for (const e of events) {
        const def = speciesMap.get(e.speciesId);
        if (!def || def.tier === 'common') continue;
        wildlifePosition(e, utcSec, pos);
        const wx = pos.x + origin.x;
        const wz = pos.z + origin.z;
        const dist = Math.hypot(wx - shipWorldPos.x, wz - shipWorldPos.z);
        if (dist > Math.min((Math.min(def.sightingRadiusM, 1800) * percent) / 100, farthestM)) continue;
        if (!seenKeys.has(e.key)) {
          seenKeys.add(e.key);
          const prev = log.get(e.speciesId);
          log.set(e.speciesId, {
            speciesId: e.speciesId,
            name: def.name,
            sea: seaBasinAt(shipWorldPos),
            count: (prev?.count ?? 0) + 1,
            lastSeenMs: nowMs,
          });
          changed = true;
        }
        const isRareOrBoil = def.tier === 'rare' || e.speciesId === 'bluefin-tuna';
        const spCool = speciesCooldown.get(e.speciesId) ?? -Infinity;
        if ((nowMs - lastNoticeMs >= 45000 || isRareOrBoil) && nowMs - spCool >= (isRareOrBoil ? 120000 : 300000)) {
          const bearingRad = Math.atan2(wx - shipWorldPos.x, wz - shipWorldPos.z);
          const deg = String(((Math.round((bearingRad * 180) / Math.PI) % 360) + 360) % 360).padStart(3, '0');
          const side = relativeSide(shipHeadingRad, bearingRad);
          const text =
            e.speciesId === 'bluefin-tuna'
              ? `Birds working a tuna boil ${side}, ${deg}°`
              : `${def.name} ${side}, ${deg}°`;
          latestNotice = { text, speciesId: e.speciesId, atMs: nowMs };
          lastNoticeMs = nowMs;
          speciesCooldown.set(e.speciesId, nowMs);
        }
      }
      if (latestNotice && nowMs - latestNotice.atMs > 16000) latestNotice = null;
      return { notice: latestNotice, changed };
    },
    entries(): SeaSighting[] {
      return Array.from(log.values()).sort((a, b) => b.lastSeenMs - a.lastSeenMs);
    },
    activeNotice(): WildlifeNotice | null {
      return latestNotice;
    },
  };
}
