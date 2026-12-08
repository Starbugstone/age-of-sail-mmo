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
  POSE_STATES,
  POSE_STRIDE,
  REST_SURFACE,
  type RestSurface,
  createPoseBatch,
  type PoseBatch,
  type WildlifeMotion,
  type WildlifeMotionOptions,
} from '../pose';

// A five-second porpoising cycle with a short excursion through the waterline.
const DOLPHIN_PERIOD_SEC = 5;
const DOLPHIN_STROKE_SEC = 1.35;
const DOLPHIN_SWIM_DEPTH_M = 0.62;
const TAU = 2 * Math.PI;
const swim = POSE_STATES.indexOf('swim'),
  leap = POSE_STATES.indexOf('leap'),
  rest = POSE_STATES.indexOf('rest'),
  fly = POSE_STATES.indexOf('fly'),
  glide = POSE_STATES.indexOf('glide'),
  graze = POSE_STATES.indexOf('graze'),
  dive = POSE_STATES.indexOf('dive');
const definitions = roster.species as WildlifeSpeciesDefinition[];
type AnimalKind = 'bird' | 'land' | 'seal' | 'swimmer' | 'dolphin' | 'flying-fish';
function kind(s: WildlifeSpeciesDefinition): AnimalKind {
  if (s.id === 'flying-fish') return 'flying-fish';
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
  distance: number;
  priority: number;
  rideStart: number;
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
      distance: 0,
      rideStart: Infinity,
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
    fish = ambient('flying-fish', 5);
  let nearbyCoast = false;
  function setEvents(events: readonly WildlifeEvent[], next: WildlifeConditions, utc: number) {
    const ship = options.ship();
    syncUtc = utc;
    const previous = new Map(groups.map((g) => [g.event.key, g.rideStart]));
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
      g.rideStart = previous.get(event.key) ?? Infinity;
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
  function draw(
    g: Group,
    ctx: FrameContext,
    ship: ReturnType<WildlifeMotionOptions['ship']>,
    local: boolean,
    utc: number,
  ) {
    if (animals >= budget.animals || g.batch.count >= g.batch.capacity) return;
    if (!local && (utc < g.event.startUtcSec || utc >= g.event.endUtcSec)) return;
    const t = ctx.timeSec;
    wildlifePosition(g.event, utc, pos);
    const skimmer = g.species.behaviours.includes('skim');
    if (skimmer && conditions?.dayPhase === 'night') return;
    if (g.raft) {
      pos.x = g.raft.x;
      pos.z = g.raft.z;
    }
    if (local && g === fish) {
      const advance = 8 + (t % 45) * 6;
      pos.x = ship.pos.x + Math.sin(ship.headingRad) * advance;
      pos.z = ship.pos.z + Math.cos(ship.headingRad) * advance;
      pos.headingRad = ship.headingRad;
    } else if (local) {
      const a = t / 36 + g.phase * TAU;
      pos.x = ship.pos.x + Math.sin(a) * 64;
      pos.z = ship.pos.z + Math.cos(a) * 64;
      pos.headingRad = a + Math.PI / 2;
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
    if (g.kind === 'dolphin' && Number.isFinite(g.rideStart) && !ctx.reducedMotion) {
      const age = utc - g.rideStart,
        duration = 30 + g.phase * 60;
      const weight = smooth(age / 8) * smooth((duration - age) / 12);
      const bx = ship.pos.x + Math.sin(ship.headingRad) * 16,
        bz = ship.pos.z + Math.cos(ship.headingRad) * 16;
      pos.x += (bx - pos.x) * weight;
      pos.z += (bz - pos.z) * weight;
      pos.headingRad +=
        Math.atan2(Math.sin(ship.headingRad - pos.headingRad), Math.cos(ship.headingRad - pos.headingRad)) * weight;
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
    const centreHeight = aquatic ? sample(pos.x, pos.z, t) : 0;
    const count = Math.min(
      flightLine ? Math.min(6, g.event.count) : g.event.count,
      budget.animals - animals,
      g.batch.capacity - g.batch.count,
    );
    const n = ctx.reducedMotion && bird ? Math.ceil(count / 2) : count;
    for (let i = 0; i < n; i++) {
      const clock = g.kind === 'dolphin' ? utc / DOLPHIN_PERIOD_SEC : t / 9;
      const f = (clock + g.phase + i * 0.381966) % 1,
        phase = f < 0 ? f + 1 : f;
      const spacing = i === 0 ? 0 : Math.min(9, Math.sqrt(i) * 2.5);
      const angle = i * 2.39996 + g.phase * TAU;
      const x = flightLine ? pos.x - i * stepX : pos.x + Math.sin(angle) * spacing,
        z = flightLine ? pos.z - i * stepZ : pos.z + Math.cos(angle) * spacing;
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
        y = bed + 0.12;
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
        const dolphin = g.kind === 'dolphin';
        if (dolphin && i > 0 && samplesUsed >= cap) break;
        const surface =
          i && (dolphin || distance < budget.full.swimmer) && samplesUsed < cap ? sample(x, z, t) : centreHeight;
        if (dolphin && bed + 0.15 > surface - DOLPHIN_SWIM_DEPTH_M) continue;
        y = surface - 0.12;
        if (dolphin) {
          y = surface - DOLPHIN_SWIM_DEPTH_M;
          const progress = (phase * DOLPHIN_PERIOD_SEC) / DOLPHIN_STROKE_SEC;
          if (progress < 1) {
            // A raised cosine joins level swimming with zero velocity at both ends.
            // Pitch follows its vertical derivative through emergence, crest and re-entry.
            const rise = ctx.reducedMotion ? 0.72 : 1.2;
            y += 0.5 * rise * (1 - Math.cos(TAU * progress));
            const verticalMs = (Math.PI * rise * Math.sin(TAU * progress)) / DOLPHIN_STROKE_SEC;
            const forwardMs = g.event.track.kind === 'lane' ? g.event.track.speedMs : 0;
            pitch = Math.atan2(verticalMs, Math.max(2, forwardMs));
            state = leap;
          }
        } else if (g.kind === 'flying-fish') {
          const arc = Math.sin(phase * TAU);
          y += arc * (arc > 0 ? (ctx.reducedMotion ? 0.25 : 1.6) : 0.9);
          pitch = Math.cos(phase * TAU) * (ctx.reducedMotion ? 0.12 : 0.38);
          state = arc > 0.15 ? leap : swim;
        }
        if (g.event.leavesAtUtcSec !== undefined) {
          y -= smooth((utc - g.event.leavesAtUtcSec) / 20) * 4;
          state = dive;
        }
        y = Math.max(bed + 0.15, y);
      }
      const slot = g.batch.count++;
      g.batch.restSurface[slot] = support;
      const offset = slot * POSE_STRIDE,
        data = g.batch.data;
      data[offset] = x;
      data[offset + 1] = y;
      data[offset + 2] = z;
      data[offset + 3] = pos.headingRad;
      data[offset + 4] = pitch;
      data[offset + 5] = roll;
      data[offset + 6] = phase;
      data[offset + 7] = state;
      animals++;
    }
  }
  return {
    batches,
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
      const ship = options.ship();
      for (let i = 0; i < groups.length && animals < budget.animals; i++) draw(groups[i]!, ctx, ship, false, utc);
      const flock = nearbyCoast ? gull : shearwater;
      if (eligible(flock)) draw(flock, ctx, ship, true, utc);
      if (!ctx.reducedMotion && eligible(fish) && ship.speedMs >= knotsToMs(3) && ctx.timeSec % 45 < 4)
        draw(fish, ctx, ship, true, utc);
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
