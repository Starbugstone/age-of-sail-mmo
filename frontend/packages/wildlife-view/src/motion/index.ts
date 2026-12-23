import {
  MAX_WILDLIFE_ANIMALS,
  WILDLIFE_BUDGETS,
  wildlifeMotionSamples,
  knotsToMs,
  scheduleHash,
  wildlifePosition,
  type FrameContext,
  type QualityPreset,
  type WildlifeConditions,
  type WildlifeEvent,
  type WildlifeSpeciesDefinition,
} from '@aos/contracts';
import roster from '@shared/data/wildlife/species.json';
import {
  BIRD_PLUNGE,
  BIRD_RISE,
  BIRD_SIT,
  BIRD_WHEEL,
  BOIL_SLOTS,
  FISH_HIDDEN,
  FISH_LEAP,
  FISH_SLASH,
  PLUNGE_ENTRY,
  boilBird,
  boilBirds,
  boilDrift,
  boilFish,
  boilHash,
  boilRadiusM,
  boilStrength,
  createBoilBird,
  entryAgeSec,
  createFishBreak,
  fishBreak,
} from '../boil';
import {
  POSE_STATES,
  POSE_STRIDE,
  REST_SURFACE,
  type BoilState,
  COMPANY_GULLS_HEARD_M,
  type CompanyGulls,
  type RestSurface,
  createPoseBatch,
  type PoseBatch,
  type WildlifeMotion,
  type WildlifeMotionOptions,
} from '../pose';
import { ShipCompany, createFishGlide, flightSpec, flyingFishGlide } from './company';
import { FLUSH_RANGE_M, FLUSH_SPEED_MS, RAFT_GONE_SEC, createRaftBird, raftBird, raftRadiusM } from './raft';
import { ADULT_LENGTH_M, SIZE_VARIATION } from '../pelagic';

// Individuals vary the time between leaps, but keep the same brief stroke through the surface.
const DOLPHIN_PERIOD_SEC = 5;
const DOLPHIN_STROKE_SEC = 1.52;
const DOLPHIN_SWIM_DEPTH_M = 0.62;
const TAU = 2 * Math.PI;
const swim = POSE_STATES.indexOf('swim'),
  leap = POSE_STATES.indexOf('leap'),
  rest = POSE_STATES.indexOf('rest'),
  fly = POSE_STATES.indexOf('fly'),
  glide = POSE_STATES.indexOf('glide'),
  graze = POSE_STATES.indexOf('graze'),
  dive = POSE_STATES.indexOf('dive'),
  surface = POSE_STATES.indexOf('surface'),
  plunge = POSE_STATES.indexOf('plunge');
/** Flight speeds of the birds over a boil, metres per second: tuning defaults. */
const SHEARWATER_MS = 11,
  GULL_MS = 9;
const definitions = roster.species as WildlifeSpeciesDefinition[];
type AnimalKind = 'bird' | 'land' | 'seal' | 'swimmer' | 'dolphin' | 'flying-fish' | 'boil';
function kind(s: WildlifeSpeciesDefinition): AnimalKind {
  if (s.id === 'flying-fish') return 'flying-fish';
  if (s.behaviours.includes('boil')) return 'boil';
  if (s.behaviours.includes('bow-ride')) return 'dolphin';
  if (s.behaviours.includes('haul-out')) return 'seal';
  if (s.land) return 'land';
  if (s.behaviours.some((b) => ['soar', 'skim', 'plunge-dive', 'perch', 'hover'].includes(b))) return 'bird';
  return 'swimmer';
}
interface Group {
  event: WildlifeEvent;
  species: WildlifeSpeciesDefinition;
  batch: PoseBatch;
  kind: AnimalKind;
  phase: number;
  /** The event key's hash: what a boil draws its fish and birds from. */
  seed: number;
  distance: number;
  priority: number;
  /** When dolphins took the bow, or a raft of gulls was put up, and which way it fled. */
  rideStart: number;
  fledRad: number;
  raft?: { x: number; z: number };
}
const smooth = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

export function createWildlifeMotion(options: WildlifeMotionOptions): WildlifeMotion {
  const { world, sampler } = options;
  if (!sampler.heightAt) throw new Error('Wildlife motion requires allocation-free WaveSampler.heightAt');
  const heightAt = sampler.heightAt.bind(sampler);
  let samplesUsed = 0,
    animals = 0;
  let budget = WILDLIFE_BUDGETS[options.quality],
    cap = wildlifeMotionSamples(options.quality);
  let syncUtc: number | undefined,
    utcOffset = 0;
  let groups: Group[] = [],
    conditions: WildlifeConditions | undefined;
  const batches = definitions.map((s) => createPoseBatch(s.id, MAX_WILDLIFE_ANIMALS));
  const speciesById = new Map(definitions.map((s, i) => [s.id, { species: s, batch: batches[i]!, kind: kind(s) }]));
  const pos = { x: 0, z: 0, headingRad: 0 };
  const emptyTrack = { kind: 'loiter' as const, centre: { x: 0, z: 0 }, radiusM: 0, periodSec: 0 };
  function group(event: WildlifeEvent): Group | undefined {
    const info = speciesById.get(event.speciesId);
    if (!info) return;
    return {
      ...info,
      event,
      priority: info.species.tier === 'rare' ? 0 : info.species.tier === 'occasional' ? 1 : 2,
      phase: (scheduleHash(event.key) % 10000) / 10000,
      seed: scheduleHash(event.key) | 0,
      distance: 0,
      rideStart: Infinity,
      fledRad: 0,
    };
  }
  function ambient(id: string, count: number) {
    return group({
      key: 'local/' + id,
      speciesId: id,
      count,
      layer: 'cell',
      startUtcSec: 0,
      endUtcSec: Infinity,
      track: emptyTrack,
    })!;
  }
  const gull = ambient('yellow-legged-gull', 6),
    shearwater = ambient('scopolis-shearwater', 5),
    flyingFish = ambient('flying-fish', 5);
  /** The ship's own birds fly (./company.ts): they are stepped, not placed round her. */
  const gullCompany = new ShipCompany(gull.event.count, flightSpec(gull.species.id)!, gull.seed),
    shearwaterCompany = new ShipCompany(shearwater.event.count, flightSpec(shearwater.species.id)!, shearwater.seed);
  const fishGlide = createFishGlide();
  /** The burst of flying fish in the air: which 45 s window, and where the ship lay when it began. */
  let burst = -1,
    burstX = 0,
    burstZ = 0,
    burstHeading = 0;
  let nearbyCoast = false;
  const companyGulls: CompanyGulls = { count: 0, nearestM: Infinity, x: 0, y: 0, z: 0 };
  const boils: BoilState[] = Array.from({ length: BOIL_SLOTS }, () => ({
    x: 0,
    y: 0,
    z: 0,
    radiusM: 0,
    strength: 0,
    fish: 0,
    birds: 0,
    plunging: 0,
    entryAgeSec: Infinity,
    entryId: 0,
    entrySlash: false,
  }));
  let boilCount = 0;
  const fish = createFishBreak(),
    wheeler = createBoilBird();
  const boilFlocks = [speciesById.get('scopolis-shearwater'), speciesById.get('yellow-legged-gull')];
  /**
   * A feeding shoal (../boil.ts): the fish that are breaking the surface now, and the shearwaters
   * and gulls working it. Fish under the surface are not posed. One wave sample for the patch, one
   * for each fish in the air and each bird at the water while the allowance lasts; after that the
   * patch's own height stands in.
   */
  function drawBoil(g: Group, ctx: FrameContext, utc: number) {
    const t = ctx.timeSec,
      reduced = !!ctx.reducedMotion;
    wildlifePosition(g.event, utc, pos);
    boilDrift(g.seed, utc, pos);
    const cx = pos.x,
      cz = pos.z;
    if (world.elevationAt(cx, cz) > -2 || samplesUsed >= cap) return;
    const centre = sample(cx, cz, t);
    const strength = boilStrength(g.event, utc);
    const radius = boilRadiusM(g.event.count) * (0.5 + 0.5 * strength);
    const state = boils[boilCount];
    let shown = 0,
      flying = 0,
      plunging = 0;
    let entryAge = Infinity,
      entryId = 0,
      entrySlash = false;
    const slots = Math.round(boilFish(g.event.count, budget) * strength);
    for (let i = 0; i < slots && animals < budget.animals && g.batch.count < g.batch.capacity; i++) {
      if (fishBreak(g.seed, i, utc, radius, reduced, fish).kind === FISH_HIDDEN) continue;
      const x = cx + fish.dx,
        z = cz + fish.dz;
      const top = samplesUsed < cap ? sample(x, z, t) : centre;
      const slot = g.batch.count++;
      g.batch.restSurface[slot] = REST_SURFACE.none;
      const o = slot * POSE_STRIDE,
        data = g.batch.data;
      data[o] = x;
      data[o + 1] = top + fish.lift;
      data[o + 2] = z;
      data[o + 3] = fish.headingRad;
      data[o + 4] = fish.pitch;
      data[o + 5] = fish.roll;
      data[o + 6] = fish.phase;
      data[o + 7] = fish.kind === FISH_LEAP ? leap : fish.kind === FISH_SLASH ? surface : swim;
      animals++;
      shown++;
      // The drawn fish that fell back in most lately: its splash is what the boil is heard by.
      const wet = entryAgeSec(fish);
      if (wet >= 0 && wet < entryAge) {
        entryAge = wet;
        entryId = i * 1e7 + (fish.cycle % 1e7);
        entrySlash = fish.kind === FISH_SLASH;
      }
    }
    const wanted = boilBirds(g.event.count, budget);
    const birds = reduced ? Math.ceil(wanted / 2) : wanted;
    const age = utc - g.event.startUtcSec,
      left = g.event.endUtcSec - utc;
    for (let i = 0; i < birds && animals < budget.animals; i++) {
      // Three shearwaters to two gulls.
      const gullTurn = i % 5 >= 3;
      const flock = boilFlocks[gullTurn ? 1 : 0];
      if (!flock || flock.batch.count >= flock.batch.capacity) continue;
      boilBird(g.seed, i, utc, radius, gullTurn ? GULL_MS : SHEARWATER_MS, age, left, reduced, wheeler);
      const x = cx + wheeler.dx,
        z = cz + wheeler.dz;
      if (reduced && Math.hypot(x - ctx.camera.globalPosition.x, z - ctx.camera.globalPosition.z) < 15) continue;
      const act = wheeler.act;
      const top = wheeler.heightM < 1 && samplesUsed < cap ? sample(x, z, t) : centre;
      const slot = flock.batch.count++;
      flock.batch.restSurface[slot] = act === BIRD_SIT ? REST_SURFACE.floating : REST_SURFACE.none;
      const o = slot * POSE_STRIDE,
        data = flock.batch.data;
      data[o] = x;
      data[o + 1] = top + wheeler.heightM;
      data[o + 2] = z;
      data[o + 3] = wheeler.headingRad;
      data[o + 4] = wheeler.pitch;
      data[o + 5] = wheeler.roll;
      data[o + 6] = wheeler.phase;
      // On the wing a bird beats for a moment and glides for a longer one, each on its own clock.
      const beating = (utc / 3.1 + boilHash(g.seed, i + 101, 6)) % 1 < 0.45;
      data[o + 7] = act === BIRD_PLUNGE ? plunge : act === BIRD_SIT ? rest : act === BIRD_RISE || beating ? fly : glide;
      animals++;
      flying++;
      if (act === BIRD_SIT || (act === BIRD_PLUNGE && wheeler.phase >= PLUNGE_ENTRY)) plunging++;
    }
    if (state) {
      state.x = cx;
      state.y = centre;
      state.z = cz;
      state.radiusM = radius;
      state.strength = strength;
      state.fish = shown;
      state.birds = flying;
      state.plunging = plunging;
      state.entryAgeSec = entryAge;
      state.entryId = entryId;
      state.entrySlash = entrySlash;
      boilCount++;
    }
  }
  const rafted = createRaftBird();
  /** What the sound hears of a gull: only one that is drawn, by its range from the camera. */
  function hearGull(ctx: FrameContext, x: number, y: number, z: number) {
    const eye = ctx.camera.globalPosition;
    const range = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    if (range >= COMPANY_GULLS_HEARD_M) return;
    companyGulls.count++;
    if (range >= companyGulls.nearestM) return;
    companyGulls.nearestM = range;
    companyGulls.x = x;
    companyGulls.y = y;
    companyGulls.z = z;
  }
  /** Gulls resting on the sea, or working over a boat that is hauling her nets. */
  function drawFlock(g: Group, ctx: FrameContext, ship: ReturnType<WildlifeMotionOptions['ship']>, utc: number) {
    const t = ctx.timeSec,
      reduced = !!ctx.reducedMotion,
      boat = g.event.flock === 'boat';
    wildlifePosition(g.event, utc, pos);
    const cx = pos.x,
      cz = pos.z;
    if (world.elevationAt(cx, cz) > -1 || samplesUsed >= cap) return;
    const dx = cx - ship.pos.x,
      dz = cz - ship.pos.z;
    if (
      !boat &&
      g.rideStart === Infinity &&
      ship.speedMs >= FLUSH_SPEED_MS &&
      Math.hypot(dx, dz) < FLUSH_RANGE_M + raftRadiusM(g.event.count)
    ) {
      g.rideStart = utc;
      g.fledRad = Math.atan2(dx, dz);
    }
    const since = utc - g.rideStart;
    if (since > RAFT_GONE_SEC) return;
    const centre = sample(cx, cz, t);
    const n = reduced ? Math.ceil(g.event.count / 2) : g.event.count;
    for (let i = 0; i < n && animals < budget.animals && g.batch.count < g.batch.capacity; i++) {
      let x: number, y: number, z: number, heading: number, pitch: number, roll: number, state: number;
      let phase = (t / 9 + g.phase + i * 0.381966) % 1;
      if (boat) {
        const act = boilBird(
          g.seed,
          i,
          utc,
          15,
          GULL_MS,
          utc - g.event.startUtcSec,
          g.event.endUtcSec - utc,
          reduced,
          wheeler,
        ).act;
        x = cx + wheeler.dx;
        z = cz + wheeler.dz;
        // Clear of her yards, and down to the water only beside the net.
        y = centre + wheeler.heightM + (act === BIRD_WHEEL ? 5 : 0);
        heading = wheeler.headingRad;
        pitch = wheeler.pitch;
        roll = wheeler.roll;
        if (act === BIRD_PLUNGE) phase = wheeler.phase;
        state = act === BIRD_PLUNGE ? plunge : act === BIRD_SIT ? rest : act === BIRD_RISE || phase < 0.4 ? fly : glide;
      } else {
        raftBird(g.seed, i, since, g.fledRad, rafted);
        x = cx + rafted.dx;
        z = cz + rafted.dz;
        const top = !rafted.flying && samplesUsed < cap ? sample(x, z, t) : centre;
        y = rafted.flying ? centre * Math.max(0, 1 - rafted.heightM / 6) + rafted.heightM : top;
        heading = rafted.headingRad;
        pitch = rafted.pitch;
        roll = reduced ? 0 : rafted.roll;
        state = !rafted.flying ? rest : rafted.beating ? fly : glide;
      }
      if (reduced && Math.hypot(x - ctx.camera.globalPosition.x, z - ctx.camera.globalPosition.z) < 15) continue;
      const slot = g.batch.count++;
      g.batch.restSurface[slot] = state === rest ? REST_SURFACE.floating : REST_SURFACE.none;
      const o = slot * POSE_STRIDE,
        data = g.batch.data;
      data[o] = x;
      data[o + 1] = y;
      data[o + 2] = z;
      data[o + 3] = heading;
      data[o + 4] = pitch;
      data[o + 5] = roll;
      data[o + 6] = phase;
      data[o + 7] = state;
      animals++;
      if (state !== rest) hearGull(ctx, x, y, z);
    }
  }
  function setEvents(events: readonly WildlifeEvent[], next: WildlifeConditions, utc: number) {
    const ship = options.ship();
    syncUtc = utc;
    const previous = new Map(groups.map((g) => [g.event.key, g]));
    const updated: Group[] = [];
    for (const event of events) {
      const g = group(event);
      if (!g) continue;
      wildlifePosition(event, utc, pos);
      // Large shearwater groups raft beside their islet at dusk. The baked colony anchor can
      // be ashore, so find a wet centre once at refresh and check each resting bird against land.
      if (next.dayPhase === 'dusk' && event.siteId && g.species.behaviours.includes('raft')) {
        for (let distance = 0; distance <= 250 && !g.raft; distance += 25) {
          for (let bearing = 0; bearing < 8; bearing++) {
            const x = pos.x + distance * Math.sin((bearing * Math.PI) / 4),
              z = pos.z + distance * Math.cos((bearing * Math.PI) / 4);
            if (world.elevationAt(x, z) < -1) {
              g.raft = { x, z };
              break;
            }
          }
        }
      }
      g.distance = Math.hypot(pos.x - ship.pos.x, pos.z - ship.pos.z);
      const before = previous.get(event.key);
      g.rideStart = before?.rideStart ?? Infinity;
      g.fledRad = before?.fledRad ?? 0;
      updated.push(g);
    }
    groups = updated.sort(
      (a, b) => a.priority - b.priority || a.distance - b.distance || (a.event.key < b.event.key ? -1 : 1),
    );
    conditions = next;
    nearbyCoast = false;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      for (let d = 250; d <= 1000; d *= 2) {
        const x = ship.pos.x + Math.sin(angle) * d,
          z = ship.pos.z + Math.cos(angle) * d;
        if (world.elevationAt(x, z) >= 0) nearbyCoast = true;
      }
    }
  }
  function sample(x: number, z: number, t: number) {
    samplesUsed++;
    return heightAt(x, z, t);
  }
  function eligible(g: Group) {
    const when = g.species.when;
    return (
      conditions &&
      when.dayPhases.includes(conditions.dayPhase) &&
      when.seasons.includes(conditions.season) &&
      when.seaStates.includes(conditions.seaState)
    );
  }
  /**
   * The ship's company on the wing. Every bird's heading, pitch and bank are those of the flight it
   * is making through the world; one wave sample each keeps it clear of the sea under it.
   */
  function drawCompany(g: Group, company: ShipCompany, ctx: FrameContext) {
    const t = ctx.timeSec;
    if (g.species.behaviours.includes('skim') && conditions?.dayPhase === 'night') return;
    const n = ctx.reducedMotion ? Math.ceil(company.count / 2) : company.count;
    for (let i = 0; i < n; i++) {
      if (animals >= budget.animals || g.batch.count >= g.batch.capacity || samplesUsed >= cap) return;
      if (company.away(i)) continue;
      const x = company.x(i),
        z = company.z(i);
      if (x < world.bounds.minX || x >= world.bounds.maxX || z < world.bounds.minZ || z >= world.bounds.maxZ) continue;
      if (ctx.reducedMotion && Math.hypot(x - ctx.camera.globalPosition.x, z - ctx.camera.globalPosition.z) < 15)
        continue;
      const f = (t / 9 + g.phase + i * 0.381966) % 1;
      const slot = g.batch.count++;
      g.batch.restSurface[slot] = REST_SURFACE.none;
      const o = slot * POSE_STRIDE,
        data = g.batch.data;
      const y = Math.max(world.elevationAt(x, z), sample(x, z, t)) + company.heightM(i);
      data[o] = x;
      data[o + 1] = y;
      data[o + 2] = z;
      if (g === gull) hearGull(ctx, x, y, z);
      data[o + 3] = company.headingRad(i);
      data[o + 4] = company.pitch(i);
      data[o + 5] = ctx.reducedMotion ? 0 : company.roll(i);
      data[o + 6] = f;
      data[o + 7] = f < 0.35 ? fly : glide;
      animals++;
    }
  }
  /**
   * Flying fish flushed by the bow, for the first 4 s of each 45 s. The burst is fixed in the world
   * where the ship lay when it began: each fish glides its own straight line from there.
   */
  function drawFlyingFish(ctx: FrameContext, ship: ReturnType<WildlifeMotionOptions['ship']>) {
    const t = ctx.timeSec,
      g = flyingFish;
    const window = Math.floor(t / 45);
    if (window !== burst) {
      burst = window;
      burstX = ship.pos.x;
      burstZ = ship.pos.z;
      burstHeading = ship.headingRad;
    }
    for (let i = 0; i < g.event.count; i++) {
      if (animals >= budget.animals || g.batch.count >= g.batch.capacity || samplesUsed >= cap) return;
      if (!flyingFishGlide(burst, i, t - 45 * window, burstHeading, fishGlide).out) continue;
      const x = burstX + fishGlide.dx,
        z = burstZ + fishGlide.dz;
      if (x < world.bounds.minX || x >= world.bounds.maxX || z < world.bounds.minZ || z >= world.bounds.maxZ) continue;
      if (world.elevationAt(x, z) >= -0.4) continue;
      const slot = g.batch.count++;
      g.batch.restSurface[slot] = REST_SURFACE.none;
      const o = slot * POSE_STRIDE,
        data = g.batch.data;
      data[o] = x;
      data[o + 1] = sample(x, z, t) - 0.12 + fishGlide.lift;
      data[o + 2] = z;
      data[o + 3] = fishGlide.headingRad;
      data[o + 4] = fishGlide.pitch;
      data[o + 5] = 0;
      data[o + 6] = (t / 9 + i * 0.381966) % 1;
      data[o + 7] = fishGlide.lift > 0.15 ? leap : swim;
      animals++;
    }
  }
  function draw(g: Group, ctx: FrameContext, ship: ReturnType<WildlifeMotionOptions['ship']>, utc: number) {
    if (animals >= budget.animals || g.batch.count >= g.batch.capacity) return;
    if (utc < g.event.startUtcSec || utc >= g.event.endUtcSec) return;
    if (g.kind === 'boil') return drawBoil(g, ctx, utc);
    if (g.event.flock) return drawFlock(g, ctx, ship, utc);
    const t = ctx.timeSec;
    wildlifePosition(g.event, utc, pos);
    const skimmer = g.species.behaviours.includes('skim');
    if (skimmer && conditions?.dayPhase === 'night') return;
    if (g.raft) {
      pos.x = g.raft.x;
      pos.z = g.raft.z;
    }
    const distance = Math.hypot(pos.x - ship.pos.x, pos.z - ship.pos.z);
    if (
      g.kind === 'dolphin' &&
      !ctx.reducedMotion &&
      ship.speedMs >= knotsToMs(4) &&
      distance <= (g.species.id === 'bottlenose-dolphin' ? 80 : 150) &&
      g.rideStart === Infinity
    )
      g.rideStart = utc;
    let riding = 0;
    const sx = Math.sin(ship.headingRad),
      sz = Math.cos(ship.headingRad);
    if (g.kind === 'dolphin' && Number.isFinite(g.rideStart) && !ctx.reducedMotion) {
      const age = utc - g.rideStart,
        duration = 30 + g.phase * 60;
      riding = smooth(age / 8) * smooth((duration - age) / 12);
      const bow = (ship.hull?.lengthM ?? 27) / 2 + 5;
      pos.x += (ship.pos.x + sx * bow - pos.x) * riding;
      pos.z += (ship.pos.z + sz * bow - pos.z) * riding;
      pos.headingRad +=
        Math.atan2(Math.sin(ship.headingRad - pos.headingRad), Math.cos(ship.headingRad - pos.headingRad)) * riding;
    }
    // A small meander about the shared lane. Derive yaw from its tangent so the
    // snout leads the body through each turn, without moving the scheduled track.
    const shark = g.species.id === 'blue-shark';
    const turn = TAU * (utc / 19 + g.phase);
    if (shark && !ctx.reducedMotion && g.event.track.kind === 'lane') {
      const sway = 1.25 * Math.sin(turn);
      pos.x += Math.cos(pos.headingRad) * sway;
      pos.z -= Math.sin(pos.headingRad) * sway;
      pos.headingRad += Math.atan2(1.25 * (TAU / 19) * Math.cos(turn), Math.max(0.7, g.event.track.speedMs));
    }
    const bird = g.kind === 'bird',
      grounded = g.kind === 'land' || g.kind === 'seal';
    const resting =
      !!g.raft || (bird && g.event.siteId !== undefined && g.species.behaviours.includes('perch') && distance >= 80);
    const flightLine = skimmer && !resting;
    const stepX = 6 * Math.sin(pos.headingRad),
      stepZ = 6 * Math.cos(pos.headingRad);
    let lastSurface = 0,
      lastSampledIndex = -2;
    const aquatic = !bird && !grounded;
    if (aquatic && samplesUsed >= cap) return;
    const centreHeight = aquatic && riding === 0 ? sample(pos.x, pos.z, t) : 0;
    const count = Math.min(
      flightLine ? Math.min(6, g.event.count) : g.event.count,
      budget.animals - animals,
      g.batch.capacity - g.batch.count,
    );
    const n = ctx.reducedMotion && bird ? Math.ceil(count / 2) : count;
    const whales = g.species.behaviours.includes('blow');
    const dolphin = g.kind === 'dolphin';
    const maxLength = (ADULT_LENGTH_M[g.species.id] ?? 2.2) * (1 + SIZE_VARIATION);
    for (let i = 0; i < n; i++) {
      const period = dolphin ? DOLPHIN_PERIOD_SEC + 0.6 * Math.sin(TAU * g.phase + 2.4 * i) : 9;
      const clock = dolphin ? (utc - g.event.startUtcSec) / period : t / period;
      const stroke = clock + g.phase + i * 0.381966;
      const phase = stroke - Math.floor(stroke);
      // Whales need a clear fluke span. Followers hold station off opposite
      // quarters instead of occupying the same water as the leader.
      const spacing = whales ? Math.ceil(i / 2) * (maxLength + 1.5) : Math.min(9, Math.sqrt(i) * 2.5);
      const angle = whales ? pos.headingRad + (i % 2 ? 2.2 : -2.2) : i * 2.39996 + g.phase * TAU;
      let x = flightLine ? pos.x - i * stepX : pos.x + Math.sin(angle) * spacing,
        z = flightLine ? pos.z - i * stepZ : pos.z + Math.cos(angle) * spacing;
      let heading = pos.headingRad;
      if (riding > 0) {
        // Pair off on either bow. Outer riders drop back and weave just outside
        // the bow wave, leaving the view down the bowsprit clear.
        const side = i % 2 ? -1 : 1;
        const rank = Math.floor(i / 2);
        const arc = TAU * (utc / 7.5 + i * 0.382 + g.phase);
        const row = rank % 4;
        const aft = 3.65 * row + 1.25 * Math.sin(arc) + 0.6 * side;
        const offset = row === 0 ? 2.1 : (ship.hull?.beamM ?? 7.1) / 2 + 2.4 + (row - 1) * 1.8;
        const across = side * (offset + 4.1 * Math.floor(rank / 4) + 0.65 * Math.cos(arc));
        x += (pos.x + sz * across - sx * aft - x) * riding;
        z += (pos.z - sx * across - sz * aft - z) * riding;
        const speed = ship.speedMs - 1.25 * (TAU / 7.5) * Math.cos(arc);
        heading -= riding * side * Math.atan2(0.65 * (TAU / 7.5) * Math.sin(arc), Math.max(1, speed));
      }
      const bed = world.elevationAt(x, z);
      if (x < world.bounds.minX || x >= world.bounds.maxX || z < world.bounds.minZ || z >= world.bounds.maxZ) continue;
      if (
        ctx.reducedMotion &&
        bird &&
        Math.hypot(x - ctx.camera.globalPosition.x, z - ctx.camera.globalPosition.z) < 15
      )
        continue;
      let support: RestSurface = REST_SURFACE.none;
      let y: number,
        progressInPose = phase,
        pitch = 0,
        roll = 0,
        state = swim;
      if (g.raft && bed >= -0.1) continue;
      if (grounded) {
        if (
          (g.species.land && (bed < g.species.land.minElevationM || bed > g.species.land.maxElevationM)) ||
          (g.kind === 'seal' && bed < 0.5)
        )
          continue;
        y = bed;
        state = g.species.behaviours.includes('graze') ? graze : rest;
      } else if (resting && bed >= 0) {
        support = REST_SURFACE.perched;
        y = bed;
        state = rest;
      } else if (bird) {
        const needsAhead = flightLine && lastSampledIndex !== i - 1;
        if (samplesUsed + (needsAhead ? 2 : 1) > cap) break;
        const surface = sample(x, z, t);
        if (resting) {
          if (distance < budget.full.bird && samplesUsed + 2 <= cap) {
            pitch = Math.atan2(sample(x, z + 1, t) - surface, 1);
            roll = -Math.atan2(sample(x + 1, z, t) - surface, 1);
          }
          support = REST_SURFACE.floating;
          y = surface;
          state = rest;
        } else {
          // In a flight line each follower's look-ahead is the preceding bird's exact sample.
          const ahead = needsAhead ? sample(x + stepX, z + stepZ, t) : flightLine ? lastSurface : surface;
          lastSurface = surface;
          lastSampledIndex = i;
          const height = skimmer ? 0.8 : 5;
          y = Math.max(bed, surface, ahead) + height + Math.sin(phase * Math.PI) * 0.6;
          state = phase < 0.35 ? fly : glide;
          roll = ctx.reducedMotion ? 0 : Math.sin(phase * TAU) * 0.15;
        }
      } else {
        if (bed >= -0.4) continue;
        // Each dolphin crosses its own waterline. When its sample cannot be paid for,
        // omit that individual instead of reusing a neighbouring crest or trough.
        if (dolphin && (i > 0 || riding > 0) && samplesUsed >= cap) break;
        const surface =
          (i || riding > 0) && (dolphin || distance < budget.full.swimmer) && samplesUsed < cap
            ? sample(x, z, t)
            : centreHeight;
        g.batch.waterline[g.batch.count] = surface;
        if (dolphin && bed + 0.15 > surface - DOLPHIN_SWIM_DEPTH_M) continue;
        y = surface - 0.12;
        let gap = distance;
        if ((whales || shark || dolphin) && ship.hull) {
          // Project this animal's length onto the ship's axes. Only the local
          // surfacing changes, so captains still share the scheduled track.
          const dx = x - ship.pos.x,
            dz = z - ship.pos.z;
          const angle = heading - ship.headingRad;
          const half = maxLength / 2;
          const fore = Math.abs(dx * sx + dz * sz) - ship.hull.lengthM / 2 - half * Math.abs(Math.cos(angle));
          const side = Math.abs(dx * sz - dz * sx) - ship.hull.beamM / 2 - half * Math.abs(Math.sin(angle));
          gap = Math.hypot(Math.max(0, fore), Math.max(0, side));
        }
        if (whales && ship.hull) {
          const avoid = smooth((10 - gap) / 7.5);
          if (avoid > 0) {
            state = dive;
            progressInPose = avoid;
            y -= 5 * avoid;
          }
        } else if (shark) {
          // The shoulders occasionally part the surface. The two fins remain
          // the high points. Inside a boat length the shark can sound clear.
          const retreat = smooth((8 - gap) / 7);
          const skim = ctx.reducedMotion ? 0 : 0.055 * Math.cos(3 * turn) + 0.019 * Math.sin(turn);
          const depth = 0.203 + skim + 1.18 * retreat;
          if (bed + 0.2 > surface - depth) continue;
          y = surface - depth;
          if (distance < budget.full.swimmer && samplesUsed + 2 <= cap) {
            const dx = Math.sin(pos.headingRad) * 1.15;
            const dz = Math.cos(pos.headingRad) * 1.15;
            const slope = (sample(x + dx, z + dz, t) - sample(x - dx, z - dz, t)) / 2.3;
            pitch = Math.atan(Math.max(-0.3, Math.min(0.3, slope)));
          }
          if (!ctx.reducedMotion) roll = Math.sin(turn) * 0.15 + 0.035 * Math.sin(5 * turn);
        } else if (dolphin) {
          y = surface - DOLPHIN_SWIM_DEPTH_M;
          const progress = (phase * period) / DOLPHIN_STROKE_SEC;
          if (progress < 1) {
            // A raised cosine joins level swimming with zero velocity at both ends.
            // Pitch follows its vertical derivative through emergence, crest and re-entry.
            // Change the height and bank between strokes, while the animal
            // is level below the surface. No new random state on replay.
            const variation = 2.4 * Math.floor(stroke) + g.phase * TAU;
            const rise = ctx.reducedMotion ? 0.72 : 1.37 + 0.18 * Math.sin(5.1 * i + variation);
            y += 0.5 * rise * (1 - Math.cos(TAU * progress));
            const verticalMs = (Math.PI * rise * Math.sin(TAU * progress)) / DOLPHIN_STROKE_SEC;
            const forwardMs = g.event.track.kind === 'lane' ? g.event.track.speedMs : 0;
            pitch = Math.atan2(verticalMs, Math.max(2.8, forwardMs, ship.speedMs * riding));
            if (!ctx.reducedMotion) roll = 0.23 * Math.sin(i * 3.82 + variation) * Math.sin(Math.PI * progress) ** 2;
            progressInPose = progress;
            state = leap;
          }
          if (gap < 1.6 && ship.hull) {
            const duck = smooth(1 - gap / 1.6);
            y += (surface - 1.85 - y) * duck;
            pitch *= 1 - duck;
          }
        }
        if (g.event.leavesAtUtcSec !== undefined) {
          y -= smooth((utc - g.event.leavesAtUtcSec) / 20) * 4;
          if (whales) progressInPose = 1;
          state = dive;
        }
        y = Math.max(bed + 0.15, y);
      }
      const slot = g.batch.count++;
      if (g.batch.diveTracks) g.batch.diveTracks[slot] = g.event.track;
      g.batch.restSurface[slot] = support;
      const offset = slot * POSE_STRIDE,
        data = g.batch.data;
      data[offset] = x;
      data[offset + 1] = y;
      data[offset + 2] = z;
      data[offset + 3] = heading;
      data[offset + 4] = pitch;
      data[offset + 5] = roll;
      data[offset + 6] = progressInPose;
      data[offset + 7] = state;
      animals++;
    }
  }
  return {
    batches,
    boils,
    companyGulls,
    setEvents,
    setQuality(q: QualityPreset) {
      budget = WILDLIFE_BUDGETS[q];
      cap = wildlifeMotionSamples(q);
    },
    update(ctx) {
      if (syncUtc !== undefined) {
        utcOffset = syncUtc - ctx.timeSec;
        syncUtc = undefined;
      }
      const utc = ctx.timeSec + utcOffset;
      samplesUsed = 0;
      animals = 0;
      for (let i = 0; i < batches.length; i++) batches[i]!.count = 0;
      for (let i = 0; i < boilCount; i++) boils[i]!.strength = 0;
      boilCount = 0;
      companyGulls.count = 0;
      companyGulls.nearestM = Infinity;
      const ship = options.ship();
      for (let i = 0; i < groups.length && animals < budget.animals; i++) draw(groups[i]!, ctx, ship, utc);
      // Both companies fly every frame, so the one whose waters these are not flies off and the other
      // comes in from range: neither appears beside the ship.
      const gulls = nearbyCoast && !!eligible(gull),
        shearwaters = !nearbyCoast && !!eligible(shearwater);
      gullCompany.step(ctx.timeSec, ship.pos.x, ship.pos.z, ship.headingRad, gulls);
      shearwaterCompany.step(ctx.timeSec, ship.pos.x, ship.pos.z, ship.headingRad, shearwaters);
      // Out of its hours, season or weather a company is not drawn at all, as before.
      if (eligible(gull)) drawCompany(gull, gullCompany, ctx);
      if (eligible(shearwater)) drawCompany(shearwater, shearwaterCompany, ctx);
      if (!ctx.reducedMotion && eligible(flyingFish) && ship.speedMs >= knotsToMs(3) && ctx.timeSec % 45 < 4)
        drawFlyingFish(ctx, ship);
    },
    get samplesUsed() {
      return samplesUsed;
    },
    get sampleBudget() {
      return cap;
    },
    get animals() {
      return animals;
    },
  };
}
