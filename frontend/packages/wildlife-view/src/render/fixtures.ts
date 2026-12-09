/**
 * Hand-placed wildlife for `?wildlife=fixture` and for tests: every species the renderer has, in
 * every state it can show, as a pure function of the lab clock. The schedule is bypassed, so a
 * capture or a clip can be repeated exactly. Phase is progress through `surface`, `leap`, `dive`
 * and `plunge`; the renderer runs wing beats and tail strokes on its own clocks.
 *
 * `a` is metres ahead along the heading the ship had at the first frame, `b` metres to starboard.
 * The pod is placed from where the ship is now, so it keeps station as she sails, heading as she
 * does. Everything else (birds on the wing included, so that each flies where it faces), is placed
 * from the stage: where the ship was at the first frame, taken again when she is `REANCHOR_M` from it.
 * The stage is laid out for a ship that has sailed about 30 m past it (the capture tool's ten
 * seconds under way): the rafts are then close along her port side.
 *
 * Shore life (shags, herons, goats, a seal) needs land. The fixture looks for the nearest shore within
 * `SHORE_SEARCH_M` of the ship once, and sets the animals out from that point: shags on the first
 * rock above the water and on the water off it, herons in the shallows, goats up the slope, a seal
 * on a low ledge and another swimming off it. With no shore in reach, or no world to ask, they are
 * left out. The whales keep to the stage.
 *
 * Near groups (55 animals with a shore) are for looking at. Far groups (about 260 more) exist to
 * exceed every preset's animal cap, so the lab shows the budget choosing.
 */
import { wildlifeMotionSamples, type FrameContext } from '@aos/contracts';
import {
  POSE_STATES,
  POSE_STRIDE,
  REST_SURFACE,
  createPoseBatch,
  type PoseBatch,
  type PoseState,
  type WildlifeMotion,
  type WildlifeMotionOptions,
} from '../pose';
import { PLUNGE_ENTRY } from '../boil';
import { SampleBudget } from './budget';

const REANCHOR_M = 400;
const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const fract = (x: number): number => x - Math.floor(x);
const id = (name: PoseState): number => POSE_STATES.indexOf(name);
const SWIM = id('swim'),
  SURFACE = id('surface'),
  LEAP = id('leap'),
  DIVE = id('dive'),
  FLY = id('fly'),
  GLIDE = id('glide'),
  PLUNGE = id('plunge'),
  REST = id('rest'),
  WALK = id('walk'),
  GRAZE = id('graze');

/** Extra height for a skimming bird the wave-sample budget could not cover. */
const UNSAMPLED_CLIMB_M = 3.5;
const REDUCED_CLEARANCE_M = 15;

/** How far from the ship the fixture looks for a shore, and the step it looks in. */
const SHORE_SEARCH_M = 2500;
const SHORE_STEP_M = 50;
/** Shore places found once per shore: four shag rocks, two heron shallows, the seal's ledge, nine goats. */
const SPOT_SHAG = 0,
  SPOT_HERON = 4,
  SPOT_SEAL = 6,
  SPOT_GOAT = 7,
  GOATS = 9,
  SPOTS = SPOT_GOAT + GOATS;
/** Speeds that match the strides the shaders draw, so feet do not slide: metres a second. */
const GOAT_WALK_MS = 0.6;
const HERON_WADE_MS = 0.28;

export type FixtureOptions = Pick<WildlifeMotionOptions, 'sampler' | 'quality' | 'ship'> &
  Partial<Pick<WildlifeMotionOptions, 'world'>>;

export function createFixtureMotion(options: FixtureOptions): WildlifeMotion {
  const shearwaters = createPoseBatch('scopolis-shearwater', 200);
  const gulls = createPoseBatch('yellow-legged-gull', 100);
  const dolphins = createPoseBatch('bottlenose-dolphin', 16);
  const whales = createPoseBatch('fin-whale', 2);
  const seals = createPoseBatch('monk-seal', 2);
  const shags = createPoseBatch('mediterranean-shag', 12);
  const herons = createPoseBatch('grey-heron', 4);
  const goats = createPoseBatch('goat', 12);
  const batches = [dolphins, whales, seals, gulls, shearwaters, shags, herons, goats];
  const elevationAt = options.world ? options.world.elevationAt.bind(options.world) : undefined;
  /** x, z and ground height of each shore place. */
  const spots = new Float32Array(SPOTS * 3);
  let shore = false,
    searched = false,
    searchX = 0,
    searchZ = 0,
    shoreX = 0,
    shoreZ = 0,
    // Unit vectors at the shore: inland (uphill), and along it with the land on the left.
    inX = 0,
    inZ = 1,
    alongX = 1,
    alongZ = 0;
  let quality = options.quality;
  const samples = new SampleBudget(wildlifeMotionSamples(quality));
  let anchored = false,
    stageX = 0,
    stageZ = 0,
    ox = 0,
    oz = 0,
    heading = 0,
    sin = 0,
    cos = 1,
    time = 0,
    animals = 0,
    thin = false,
    eyeX = 0,
    eyeZ = 0,
    wing = 0;

  const surface = (a: number, b: number, fallback: number): number => {
    if (!samples.take()) return fallback;
    const x = ox + a * sin + b * cos,
      z = oz + a * cos - b * sin;
    return options.sampler.heightAt?.(x, z, time) ?? options.sampler.sample(x, z, time).height;
  };

  /** Writes one animal at a world position; `support` is what a resting bird rests on. */
  const place = (
    batch: PoseBatch,
    x: number,
    z: number,
    y: number,
    bearing: number,
    pitch: number,
    roll: number,
    phase: number,
    state: number,
    support: number,
  ): void => {
    if (batch.count >= batch.capacity) return;
    // Every placement has a fixed number, so the same birds are left out on every frame.
    const number = wing++;
    if (thin && (state === FLY || state === GLIDE || state === PLUNGE)) {
      if ((number & 1) === 1 || Math.hypot(x - eyeX, z - eyeZ) < REDUCED_CLEARANCE_M) return;
    }
    const slot = batch.count++;
    batch.restSurface[slot] = support;
    const k = slot * POSE_STRIDE;
    const d = batch.data;
    d[k] = x;
    d[k + 1] = y;
    d[k + 2] = z;
    d[k + 3] = bearing;
    d[k + 4] = pitch;
    d[k + 5] = roll;
    d[k + 6] = fract(phase);
    d[k + 7] = state;
  };

  /** Writes one animal `a` metres ahead and `b` to starboard of the current origin. */
  const put = (
    batch: PoseBatch,
    a: number,
    b: number,
    y: number,
    turn: number,
    pitch: number,
    roll: number,
    phase: number,
    state: number,
  ): void =>
    place(
      batch,
      ox + a * sin + b * cos,
      oz + a * cos - b * sin,
      y,
      heading + turn,
      pitch,
      roll,
      phase,
      state,
      state === REST && (batch === gulls || batch === shearwaters) ? REST_SURFACE.floating : REST_SURFACE.none,
    );

  /**
   * Finds the nearest shore in sixteen directions from a point and sets out the shore places.
   * A few thousand terrain lookups, once per shore and never per frame.
   */
  const findShore = (fromX: number, fromZ: number): boolean => {
    if (!elevationAt) return false;
    let nearest = Infinity;
    for (let i = 0; i < 16; i++) {
      const ux = Math.sin((i * TAU) / 16),
        uz = Math.cos((i * TAU) / 16);
      for (let d = SHORE_STEP_M; d <= SHORE_SEARCH_M && d < nearest; d += SHORE_STEP_M) {
        if (elevationAt(fromX + ux * d, fromZ + uz * d) < 0.5) continue;
        // Close in on the waterline between the last wet step and this dry one.
        let wet = d - SHORE_STEP_M,
          dry = d;
        for (let n = 0; n < 8; n++) {
          const mid = 0.5 * (wet + dry);
          if (elevationAt(fromX + ux * mid, fromZ + uz * mid) >= 0) dry = mid;
          else wet = mid;
        }
        nearest = dry;
        shoreX = fromX + ux * dry;
        shoreZ = fromZ + uz * dry;
        inX = ux;
        inZ = uz;
        break;
      }
    }
    if (nearest === Infinity) return false;
    // Uphill at the waterline is the way inland; the search direction may cross the shore at a slant.
    const gx = elevationAt(shoreX + 4, shoreZ) - elevationAt(shoreX - 4, shoreZ),
      gz = elevationAt(shoreX, shoreZ + 4) - elevationAt(shoreX, shoreZ - 4);
    const steep = Math.hypot(gx, gz);
    if (steep > 1e-3) {
      inX = gx / steep;
      inZ = gz / steep;
    }
    alongX = inZ;
    alongZ = -inX;
    /** Walks inland from 40 m off the shore to the first ground at `target` metres, or the highest found. */
    const settle = (spot: number, along: number, target: number): void => {
      const bx = shoreX + alongX * along,
        bz = shoreZ + alongZ * along;
      let best = -Infinity;
      for (let d = -40; d <= 200; d += 1.5) {
        const x = bx + inX * d,
          z = bz + inZ * d;
        const e = elevationAt(x, z);
        if (e <= best) continue;
        best = e;
        spots[spot * 3] = x;
        spots[spot * 3 + 1] = z;
        spots[spot * 3 + 2] = e;
        if (e >= target) break;
      }
    };
    for (let i = 0; i < 4; i++) settle(SPOT_SHAG + i, -7 + i * 2.6, 0.7 + ((i * 5) % 3) * 0.35);
    settle(SPOT_HERON, 24, -0.12);
    settle(SPOT_HERON + 1, 38, -0.2);
    settle(SPOT_SEAL, -26, 0.7);
    for (let i = 0; i < GOATS; i++)
      settle(SPOT_GOAT + i, 62 + (i % 5) * 7.5 + Math.floor(i / 5) * 3, 11 + ((i * 7) % 9) * 3.2);
    return true;
  };

  /** A bird that drops from a glide, hits the water, sits, and climbs away: one loop of `period` s. */
  const plunger = (batch: PoseBatch, a: number, b: number, top: number, period: number, offset: number): void => {
    const t = fract(time / period + offset) * period;
    if (t < 1.6) put(batch, a - 14 + t * 8, b, top + 7, 0, 0, 0, 0, GLIDE);
    else if (t < 2.5) {
      const p = (t - 1.6) / 0.9;
      // The water is reached at PLUNGE_ENTRY; the rest of the plunge is the bird going in.
      const fall = Math.min(1, p / PLUNGE_ENTRY);
      put(batch, a - 1.2 + 1.2 * p, b, top + 7 * (1 - fall * fall) + 0.1, 0, -0.35 - 0.95 * p, 0, p, PLUNGE);
    } else if (t < period - 2.2) put(batch, a, b, top, 0.4, 0, 0, 0, REST);
    else {
      const p = (t - (period - 2.2)) / 2.2;
      put(batch, a + p * 16, b + p * 3, top + 0.2 + 6.8 * p, 0.2, 0.3 * (1 - p), 0, 0, FLY);
    }
  };

  return {
    batches,
    get samplesUsed() {
      return samples.used;
    },
    get sampleBudget() {
      return samples.limit;
    },
    get animals() {
      return animals;
    },
    setEvents() {},
    setQuality(next) {
      quality = next;
    },
    update(ctx: FrameContext) {
      const ship = options.ship();
      if (!anchored || Math.hypot(ship.pos.x - stageX, ship.pos.z - stageZ) > REANCHOR_M) {
        anchored = true;
        stageX = ship.pos.x;
        stageZ = ship.pos.z;
        heading = ship.headingRad;
        sin = Math.sin(heading);
        cos = Math.cos(heading);
      }
      time = ctx.timeSec;
      // Reduced motion: flocks on the wing are halved and nothing flies within 15 m of the camera
      // (docs/wildlife.md §9.3). Birds on the water are still and stay.
      thin = !!ctx.reducedMotion;
      eyeX = ctx.camera.globalPosition.x;
      eyeZ = ctx.camera.globalPosition.z;
      samples.begin(wildlifeMotionSamples(quality));
      for (const batch of batches) batch.count = 0;
      wing = 0;

      // --- Dolphins: a pod of six riding off the port bow. Each one cycles swim → surface (with a
      // breath) → swim → leap → dive, out of step with its neighbours.
      ox = ship.pos.x;
      oz = ship.pos.z;
      const leapHeight = ctx.reducedMotion ? 0.55 : 1.2;
      const speed = 3.2;
      for (let i = 0; i < 6; i++) {
        const a = 8 + 4 * Math.sin(time / 9 + i * 1.1) + (i % 3) * 4.5 - i * 0.6,
          b = -9 - (i % 2) * 3.5 - i * 1.7;
        const top = surface(a, b, 0);
        const t = fract(time / 8 + i * 0.37) * 8;
        if (t < 3.1) put(dolphins, a, b, top - 0.46, 0, 0, 0, 0, SWIM);
        else if (t < 4.9) {
          const p = (t - 3.1) / 1.8;
          put(dolphins, a, b, top - 0.58 + 0.5 * Math.sin(Math.PI * p), 0, 0.22 * Math.cos(Math.PI * p), 0, p, SURFACE);
        } else if (t < 5.6) put(dolphins, a, b, top - 0.5, 0, 0.1, 0, 0, SWIM);
        else if (t < 6.9) {
          const p = (t - 5.6) / 1.3;
          const rise = (4 * leapHeight * (1 - 2 * p)) / (1.3 * speed);
          put(dolphins, a, b, top - 0.3 + 4 * leapHeight * p * (1 - p), 0, Math.atan(rise), 0, p, LEAP);
        } else {
          const p = (t - 6.9) / 1.1;
          put(dolphins, a, b, top - 0.3 - 0.6 * p, 0, -0.5 * (1 - p), 0, p, DIVE);
        }
      }
      // One more lying at the surface, to show the resting pose.
      ox = stageX;
      oz = stageZ;
      put(dolphins, 25, -17, surface(25, -17, 0) - 0.13, 0.3, 0.03, 0, time * 0.2, REST);

      // --- Shore: found once, and looked for again only when the ship has left it far behind.
      const fromShore = Math.hypot(ship.pos.x - shoreX, ship.pos.z - shoreZ);
      if (
        elevationAt &&
        (shore
          ? fromShore > SHORE_SEARCH_M + REANCHOR_M
          : !searched || Math.hypot(ship.pos.x - searchX, ship.pos.z - searchZ) > REANCHOR_M)
      ) {
        searched = true;
        searchX = ship.pos.x;
        searchZ = ship.pos.z;
        shore = findShore(searchX, searchZ);
      }
      // The swimming seal circles twenty metres off its ledge; the shags float off their rocks.
      const sealTurn = TAU * (time / 44);
      const sealX = shoreX - 26 * alongX - 22 * inX + 7 * Math.sin(sealTurn),
        sealZ = shoreZ - 26 * alongZ - 22 * inZ + 7 * Math.cos(sealTurn);
      const shagX = shoreX - 3 * alongX - 14 * inX,
        shagZ = shoreZ - 3 * alongZ - 14 * inZ;
      const wave = (x: number, z: number, fallback: number): number =>
        samples.take()
          ? (options.sampler.heightAt?.(x, z, time) ?? options.sampler.sample(x, z, time).height)
          : fallback;

      // Wave samples go to the animals whose error would show first: swimmers, then birds sitting on
      // the water, then the skimming flock. On Low a raft shares its centre's sample.
      const sealTop = shore ? wave(sealX, sealZ, 0) : 0;
      // --- Fin whales: one passing a cable off the port side, one near the horizon whose blow is
      // all that shows. They travel straight and level; the renderer times the surfacing.
      const passage = fract(time / 400) * 400;
      for (let i = 0; i < 2; i++) {
        const a = i === 0 ? -260 + 2.6 * passage : 2300 + 2.6 * passage,
          b = i === 0 ? -230 : -1500;
        const x = ox + a * sin + b * cos,
          z = oz + a * cos - b * sin;
        if (elevationAt && elevationAt(x, z) > -8) continue;
        place(whales, x, z, (i === 0 ? wave(x, z, 0) : 0) - 0.12, heading, 0, 0, time / 9, SWIM, REST_SURFACE.none);
      }
      const raftTop = surface(17, -14, 0),
        gullTop = surface(29, -15, 0),
        shagTop = shore ? wave(shagX, shagZ, 0) : 0,
        shearwaterDrop = surface(40, -34, raftTop),
        gullDrop = surface(13, -16, gullTop);
      let skimTop = raftTop;

      if (shore) {
        // --- Monk seals: one hauled out on a low ledge, one swimming with its head showing.
        const ledge = SPOT_SEAL * 3;
        place(
          seals,
          spots[ledge]!,
          spots[ledge + 1]!,
          spots[ledge + 2]!,
          Math.atan2(alongX, alongZ) + 0.5,
          0,
          0,
          0,
          REST,
          REST_SURFACE.none,
        );
        place(seals, sealX, sealZ, sealTop - 0.12, sealTurn + HALF_PI, 0.16, 0, 0, SWIM, REST_SURFACE.none);

        // --- Shags: four on the rocks facing the sea, two floating off them, three low on the wing.
        const seaward = Math.atan2(-inX, -inZ);
        for (let i = 0; i < 4; i++) {
          const k = (SPOT_SHAG + i) * 3;
          place(
            shags,
            spots[k]!,
            spots[k + 1]!,
            spots[k + 2]!,
            seaward + 0.5 * Math.sin(i * 2.3),
            0,
            0,
            0,
            REST,
            REST_SURFACE.perched,
          );
        }
        for (let i = 0; i < 2; i++) {
          const x = shagX + i * 2.8 * alongX - i * 1.5 * inX,
            z = shagZ + i * 2.8 * alongZ - i * 1.5 * inZ;
          const top = i === 0 ? shagTop : wave(x, z, shagTop);
          place(shags, x, z, top, seaward + 1.1 + 0.3 * Math.sin(time * 0.2 + i), 0, 0, 0, REST, REST_SURFACE.floating);
        }
        for (let i = 0; i < 3; i++) {
          // Fast and straight along the shore, a wing's length above the water.
          const lap = fract(time / 26 + i * 0.03) * 26;
          const run = -170 + 13 * lap,
            out = 32 + i * 3;
          place(
            shags,
            shoreX + alongX * run - inX * out,
            shoreZ + alongZ * run - inZ * out,
            Math.max(shagTop, 0) + 1.3 + 0.3 * i,
            Math.atan2(alongX, alongZ),
            0.02,
            0,
            0,
            FLY,
            REST_SURFACE.none,
          );
        }

        // --- Herons: one standing in the shallows, one stalking along them, one on the wing.
        const still = SPOT_HERON * 3;
        place(
          herons,
          spots[still]!,
          spots[still + 1]!,
          spots[still + 2]!,
          seaward - 0.4,
          0,
          0,
          0,
          REST,
          REST_SURFACE.none,
        );
        {
          // Out along the shore, a wait, back, a wait: the bird only walks while it is moving.
          const k = (SPOT_HERON + 1) * 3;
          const lap = fract(time / 70);
          const reach = 0.4 * 70 * HERON_WADE_MS;
          const out = lap < 0.4 ? lap / 0.4 : lap < 0.5 ? 1 : lap < 0.9 ? 1 - (lap - 0.5) / 0.4 : 0;
          const x = spots[k]! + alongX * reach * out,
            z = spots[k + 1]! + alongZ * reach * out;
          const walking = lap < 0.4 || (lap >= 0.5 && lap < 0.9);
          place(
            herons,
            x,
            z,
            elevationAt!(x, z),
            Math.atan2(alongX, alongZ) + (lap >= 0.45 && lap < 0.95 ? Math.PI : 0),
            0,
            0,
            0,
            walking ? WALK : REST,
            REST_SURFACE.none,
          );
        }
        {
          const turn = TAU * (time / 50);
          place(
            herons,
            shoreX + 60 * alongX - 30 * inX + 70 * Math.sin(turn),
            shoreZ + 60 * alongZ - 30 * inZ + 70 * Math.cos(turn),
            9 + 2 * Math.sin(time * 0.2),
            turn + HALF_PI,
            0.03,
            0.2,
            0,
            FLY,
            REST_SURFACE.none,
          );
        }

        // --- Goats: nine up the slope. Five graze, two walk the contour and stop to graze, two stand.
        for (let i = 0; i < GOATS; i++) {
          const k = (SPOT_GOAT + i) * 3;
          const facing = Math.atan2(alongX, alongZ) + (i % 2 ? Math.PI : 0) + 0.6 * Math.sin(i * 1.7);
          if (i % 4 === 1) {
            const lap = fract(time / 40 + i * 0.31);
            const reach = 0.4 * 40 * GOAT_WALK_MS;
            const out = lap < 0.4 ? lap / 0.4 : lap < 0.5 ? 1 : lap < 0.9 ? 1 - (lap - 0.5) / 0.4 : 0;
            const x = spots[k]! + alongX * reach * out,
              z = spots[k + 1]! + alongZ * reach * out;
            place(
              goats,
              x,
              z,
              elevationAt!(x, z),
              Math.atan2(alongX, alongZ) + (lap >= 0.45 && lap < 0.95 ? Math.PI : 0),
              0,
              0,
              0,
              lap < 0.4 || (lap >= 0.5 && lap < 0.9) ? WALK : lap < 0.5 ? GRAZE : REST,
              REST_SURFACE.none,
            );
          } else
            place(
              goats,
              spots[k]!,
              spots[k + 1]!,
              spots[k + 2]!,
              facing,
              0,
              0,
              0,
              i % 4 === 3 ? REST : GRAZE,
              REST_SURFACE.none,
            );
        }
      }

      // --- Shearwaters: six shearing along a long oval whose near side runs down the port side,
      // over the pod, the way they work the water dolphins disturb. The oval is fixed to the stage:
      // set out from a ship under way, a bird would be carried along sideways to its own heading.
      ox = stageX;
      oz = stageZ;
      for (let i = 0; i < 6; i++) {
        const angle = TAU * (time / 40 + 0.5) - i * 0.055;
        const a = 20 + 110 * Math.cos(angle) + (i % 2) * 3,
          b = -63 + 45 * Math.sin(angle) - (i % 3) * 2.5;
        const turn = Math.atan2(45 * Math.cos(angle), -110 * Math.sin(angle));
        const swing = TAU * (time / 6.5) + i * 1.3;
        // With no sample left, a bird cannot see the crest ahead: it rides higher instead.
        const sampled = surface(a, b, NaN);
        if (!Number.isNaN(sampled)) skimTop = sampled;
        const top = Math.max(skimTop, 0) + (Number.isNaN(sampled) ? UNSAMPLED_CLIMB_M : 0);
        // Rising on one wing and falling on the other: the bank follows the climb.
        const height = 0.9 + 0.95 * (1 + Math.sin(swing));
        const beating = Math.sin(TAU * (time / 5.2) + i * 0.9) > 0.55;
        put(
          shearwaters,
          a,
          b,
          top + height,
          turn,
          0.06 * Math.cos(swing),
          0.3 + 0.6 * Math.cos(swing),
          0,
          beating ? FLY : GLIDE,
        );
      }
      // A raft of five on the water, close along the port side as the ship passes.
      ox = stageX;
      oz = stageZ;
      for (let i = 0; i < 5; i++) {
        const a = 17 + (i % 3) * 2.6 - i * 0.7,
          b = -14 - Math.floor(i / 3) * 2.4 - i * 0.9;
        const top = i === 0 ? raftTop : surface(a, b, raftTop);
        put(shearwaters, a, b, top, 0.5 + 0.35 * Math.sin(i * 2.1 + time * 0.2), 0, 0, time * 0.25 + i * 0.3, REST);
      }
      plunger(shearwaters, 40, -34, shearwaterDrop, 9, 0);

      // --- Gulls: five wheeling over the stern, three crossing on the wing, three on the water.
      // All fixed to the stage, like the shearwaters, so each flies where it faces.
      ox = stageX;
      oz = stageZ;
      for (let i = 0; i < 5; i++) {
        const angle = TAU * (time / 17 + i / 5);
        const radius = 20 + (i % 3) * 5;
        const a = -12 + radius * Math.cos(angle),
          b = -4 + radius * Math.sin(angle);
        const beating = fract(time / 7 + i * 0.41) < 0.22;
        put(
          gulls,
          a,
          b,
          13 + i * 3.1 + 1.5 * Math.sin(time * 0.35 + i),
          angle + Math.PI / 2,
          0.04,
          0.32,
          0,
          beating ? FLY : GLIDE,
        );
      }
      for (let i = 0; i < 3; i++) {
        // They come up the port side over the pod, the way gulls follow feeding dolphins.
        const lap = fract(time / 30 + 0.76 + i * 0.045);
        put(gulls, -150 + 350 * lap, -20 + i * 5 + 8 * lap, 7.5 + i * 1.4, 0.023, 0.03, 0, 0, FLY);
      }
      ox = stageX;
      oz = stageZ;
      for (let i = 0; i < 3; i++) {
        const a = 29 + i * 2.2,
          b = -15 - (i % 2) * 1.8;
        const top = i === 0 ? gullTop : surface(a, b, gullTop);
        put(gulls, a, b, top, -0.7 + 0.5 * i + 0.2 * Math.sin(time * 0.3 + i), 0, 0, time * 0.25, REST);
      }
      plunger(gulls, 13, -16, gullDrop, 11, 0.45);

      // --- Far groups, no wave samples: a feeding flock of gulls, a long line of shearwaters, a
      // big raft and a second pod. They are what the animal cap sorts through.
      for (let i = 0; i < 80; i++) {
        const angle = TAU * (time / (22 + (i % 7) * 3) + i * 0.618);
        const radius = 30 + ((i * 37) % 90);
        put(
          gulls,
          480 + radius * Math.cos(angle),
          160 + radius * Math.sin(angle),
          6 + ((i * 13) % 40),
          angle + Math.PI / 2,
          0,
          0.3,
          0,
          i % 4 === 0 ? FLY : GLIDE,
        );
      }
      for (let i = 0; i < 110; i++) {
        const lap = fract(time / 150 + i * 0.0061);
        put(
          shearwaters,
          -500 + 1900 * lap,
          -700 + ((i * 29) % 60) + 300 * lap,
          1.6 + ((i * 7) % 5) * 0.5,
          0.157,
          0,
          0.5 * Math.sin(time * 0.9 + i),
          0,
          i % 3 === 0 ? FLY : GLIDE,
        );
      }
      for (let i = 0; i < 60; i++)
        put(shearwaters, 300 + (i % 10) * 3.1, -260 - Math.floor(i / 10) * 3.4, 0.2, i * 0.4, 0, 0, time * 0.25, REST);
      for (let i = 0; i < 8; i++) {
        const lap = fract(time / 60) * 60;
        put(dolphins, 380 + 3 * lap + (i % 4) * 6, 260 + Math.floor(i / 4) * 7, -0.2, 0, 0, 0, 0, SWIM);
      }
      animals = 0;
      for (const batch of batches) animals += batch.count;
    },
  };
}
