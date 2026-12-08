/**
 * Hand-placed wildlife for `?wildlife=fixture` and for tests: every species the renderer has, in
 * every state it can show, as a pure function of the lab clock. The schedule is bypassed, so a
 * capture or a clip can be repeated exactly. Phase is progress through `surface`, `leap`, `dive`
 * and `plunge`; the renderer runs wing beats and tail strokes on its own clocks.
 *
 * `a` is metres ahead along the heading the ship had at the first frame, `b` metres to starboard.
 * Company (the pod, the wheeling gulls, the shearing flock) is placed from where the ship is now,
 * so it keeps station as she sails. Everything on the water and the far groups are placed from the
 * stage: where the ship was at the first frame, taken again when she is `REANCHOR_M` from it.
 * The stage is laid out for a ship that has sailed about 30 m past it (the capture tool's ten
 * seconds under way): the rafts are then close along her port side.
 *
 * Near groups (30 animals) are for looking at. Far groups (about 260 more) exist to exceed every
 * preset's animal cap, so the lab shows the budget choosing.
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
import { SampleBudget } from './budget';

const REANCHOR_M = 400;
const TAU = Math.PI * 2;
const fract = (x: number): number => x - Math.floor(x);
const id = (name: PoseState): number => POSE_STATES.indexOf(name);
const SWIM = id('swim'),
  SURFACE = id('surface'),
  LEAP = id('leap'),
  DIVE = id('dive'),
  FLY = id('fly'),
  GLIDE = id('glide'),
  PLUNGE = id('plunge'),
  REST = id('rest');

/** Extra height for a skimming bird the wave-sample budget could not cover. */
const UNSAMPLED_CLIMB_M = 3.5;
const REDUCED_CLEARANCE_M = 15;

export type FixtureOptions = Pick<WildlifeMotionOptions, 'sampler' | 'quality' | 'ship'>;

export function createFixtureMotion(options: FixtureOptions): WildlifeMotion {
  const shearwaters = createPoseBatch('scopolis-shearwater', 200);
  const gulls = createPoseBatch('yellow-legged-gull', 100);
  const dolphins = createPoseBatch('bottlenose-dolphin', 16);
  const batches = [dolphins, gulls, shearwaters];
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
  ): void => {
    if (batch.count >= batch.capacity) return;
    const x = ox + a * sin + b * cos,
      z = oz + a * cos - b * sin;
    // Every placement has a fixed number, so the same birds are left out on every frame.
    const number = wing++;
    if (thin && (state === FLY || state === GLIDE || state === PLUNGE)) {
      if ((number & 1) === 1 || Math.hypot(x - eyeX, z - eyeZ) < REDUCED_CLEARANCE_M) return;
    }
    const slot = batch.count++;
    batch.restSurface[slot] = state === REST && batch !== dolphins ? REST_SURFACE.floating : REST_SURFACE.none;
    const k = slot * POSE_STRIDE;
    const d = batch.data;
    d[k] = x;
    d[k + 1] = y;
    d[k + 2] = z;
    d[k + 3] = heading + turn;
    d[k + 4] = pitch;
    d[k + 5] = roll;
    d[k + 6] = fract(phase);
    d[k + 7] = state;
  };

  /** A bird that drops from a glide, hits the water, sits, and climbs away: one loop of `period` s. */
  const plunger = (batch: PoseBatch, a: number, b: number, top: number, period: number, offset: number): void => {
    const t = fract(time / period + offset) * period;
    if (t < 1.6) put(batch, a - 14 + t * 8, b, top + 7, 0, 0, 0, 0, GLIDE);
    else if (t < 2.5) {
      const p = (t - 1.6) / 0.9;
      put(batch, a - 1.2 + 1.2 * p, b, top + 7 * (1 - p * p) + 0.1, 0, -0.35 - 0.95 * p, 0, p, PLUNGE);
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

      // Wave samples go to the animals whose error would show first: swimmers, then birds sitting on
      // the water, then the skimming flock. On Low a raft shares its centre's sample.
      const raftTop = surface(17, -14, 0),
        gullTop = surface(29, -15, 0),
        shearwaterDrop = surface(40, -34, raftTop),
        gullDrop = surface(13, -16, gullTop);
      let skimTop = raftTop;

      // --- Shearwaters: six shearing along a long oval whose near side runs down the port side,
      // over the pod, the way they work the water dolphins disturb.
      ox = ship.pos.x;
      oz = ship.pos.z;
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
      ox = ship.pos.x;
      oz = ship.pos.z;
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
      animals = dolphins.count + gulls.count + shearwaters.count;
    },
  };
}
