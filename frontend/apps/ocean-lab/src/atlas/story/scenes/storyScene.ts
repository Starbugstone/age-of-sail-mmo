import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import {
  ramp,
  type FrameContext,
  type OceanSystem,
  type QualityPreset,
  type ShipVisual,
  type Vec2,
  type WaveSampler,
} from '@aos/contracts';
import { createBuoyancy } from '@aos/ocean';
import { HULLS } from '@aos/sailing-model';
import { rescuePaint } from '../../../distressPassengers';
import { loadLabShip } from '../../../modelAssets';
import type { Tale } from '../tale';
import { createFlames } from './flames';
import { createPlume } from './plume';
import { boatMesh, candleAt, CANDLES, crowdMesh, juryMesh, shapeMesh, skerryLamp } from './props';
import {
  stagings,
  type BoatPart,
  type Exit,
  type FloatPart,
  type Part,
  type PlumePart,
  type ShipPart,
} from './stagings';

/** The wildlife uses the slots below this one. */
const SURF_SLOT = 4;
const FADE_SEC = 1.8;
/** People and small boats are not drawn beyond this: at that range they are a pixel or two. */
const SMALL_M = 1300;
const up = Vector3.Up();

interface Host {
  readonly scene: Scene;
  readonly ocean: Pick<OceanSystem, 'addWakeSource' | 'setChurn'>;
  readonly sampler: WaveSampler;
  readonly assetBaseUrl: string;
  readonly quality: () => QualityPreset;
}
/** One frame, as each part needs it. `x`, `z` is the part's place in the scene now. */
interface Beat {
  readonly ctx: FrameContext;
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly opacity: number;
  /** Seconds since the choice changed this part. */
  readonly after: number;
  readonly exit: Exit | undefined;
  readonly night: number;
  readonly rangeM: number;
}
interface Actor {
  update(beat: Beat): void;
  hide(): void;
  dispose(): void;
  /** Whether a hull of the fleet is to be seen now. */
  hull?(): Hull;
}
type Hull = 'coming' | 'drawn' | 'stand-in' | 'gone';

/** Lays a mesh on the slope of the sea. */
function settle(node: TransformNode, sampler: WaveSampler, b: Beat, sinkM: number, follow: number) {
  const water = sampler.sample(b.x, b.z, b.ctx.timeSec);
  node.position.set(b.x, water.height - sinkM, b.z);
  const { x, z } = water.normal;
  node.rotationQuaternion ??= new Quaternion();
  const slope = Math.hypot(x, z);
  if (slope > 1e-4) {
    axis.set(z / slope, 0, -x / slope);
    Quaternion.RotationAxisToRef(axis, Math.asin(Math.min(1, slope)) * follow * (b.ctx.reducedMotion ? 0.5 : 1), lean);
  } else lean.set(0, 0, 0, 1);
  Quaternion.RotationAxisToRef(up, b.heading, yaw);
  lean.multiplyToRef(yaw, node.rotationQuaternion);
}
const lean = new Quaternion(),
  yaw = new Quaternion(),
  axis = new Vector3();

/** Longer than any end takes to play: what was decided before it was drawn has ended. */
const OVER_SEC = 3600;
/** A hull that did not arrive is asked for again after each of these. */
const AGAIN_SEC = [4, 15, 60];
/** A hull that takes longer than this is stood in for until it comes. */
const SLOW_SEC = 3;

/** The clock of what flickers and drifts by itself. It stands for a captain who wants less motion. */
const flicker = ({ ctx }: Beat) => (ctx.reducedMotion ? 0 : ctx.timeSec);

/** How far a sinking thing has gone, 0 to 1. */
const going = (b: Beat, sec: number) =>
  b.exit === 'sink' ? (b.ctx.reducedMotion ? 1 : Math.min(1, b.after / sec)) : 0;

function floatActor(part: FloatPart, host: Host, paint: StandardMaterial): Actor {
  const { scene, sampler } = host;
  if (part.shape === 'candles') return vigil(part, host, paint);
  const mesh = shapeMesh(part.shape, paint);
  mesh.scaling.setAll(part.size ?? 1);
  const lamp =
    part.shape === 'skerry'
      ? createFlames(scene, [[0, 0, 0]], 1.5)
      : part.shape === 'new-island'
        ? createFlames(scene, [[0, 0, 0]], 15)
        : undefined;
  if (lamp) lamp.mesh.parent = mesh;
  return {
    update(b) {
      const gone = going(b, 9);
      const shown = b.opacity > 0.01 && gone < 1;
      mesh.setEnabled(shown);
      if (!shown) return;
      mesh.visibility = b.opacity;
      if (part.fixed) {
        mesh.position.set(b.x, 0, b.z);
        mesh.rotation.y = b.heading;
      } else settle(mesh, sampler, b, (part.sinkM ?? 0) + gone * gone * 6, 0.8);
      // The boy swings it, as a lantern swings on the horn of a cow.
      const swing = b.ctx.reducedMotion || part.shape !== 'skerry' ? 0 : 0.24 * Math.sin(b.ctx.timeSec * 1.9);
      if (part.shape === 'new-island') lamp?.mesh.position.set(0, 12, 0);
      else lamp?.mesh.position.set(skerryLamp[0] + swing, skerryLamp[1] + 0.12 * swing * swing, skerryLamp[2]);
      lamp?.update((0.35 + 0.65 * b.night) * b.opacity, flicker(b));
    },
    hide: () => mesh.setEnabled(false),
    dispose() {
      lamp?.dispose();
      mesh.dispose();
    },
  };
}

/** A candle for each name. They lie dark until the captain's own light is shown, then burn one by one. */
function vigil(part: FloatPart, { scene, sampler }: Host, paint: StandardMaterial): Actor {
  const groups = Array.from({ length: 8 }, (_, group) => {
    const mesh = shapeMesh('candles', paint, group);
    const flames = createFlames(
      scene,
      Array.from({ length: CANDLES }, (_, i) => candleAt(i)).flatMap(([own, x, z]) =>
        own === group ? [[x, 0.5, z] as const] : [],
      ),
      0.75,
    );
    flames.mesh.parent = mesh;
    const a = group * 0.785 + 0.3;
    return { mesh, flames, out: { x: Math.sin(a) * 9.5, z: Math.cos(a) * 6.5 } };
  });
  return {
    update(b) {
      const lit = b.exit === 'light' ? (b.ctx.reducedMotion ? CANDLES + 8 : b.after * 3.2) : 0;
      for (const [i, { mesh, flames, out }] of groups.entries()) {
        mesh.setEnabled(b.opacity > 0.01);
        mesh.visibility = b.opacity;
        settle(mesh, sampler, { ...b, x: b.x + out.x, z: b.z + out.z }, 0, 1);
        flames.update(Math.min(CANDLES, Math.max(0, (lit - i) / 8)), flicker(b));
      }
    },
    hide: () => groups.forEach(({ mesh }) => mesh.setEnabled(false)),
    dispose: () => groups.forEach(({ mesh, flames }) => (flames.dispose(), mesh.dispose())),
  };
}

function boatActor(part: BoatPart, { scene, sampler }: Host, paint: StandardMaterial): Actor {
  const mesh = boatMesh(part, paint);
  const jury = part.mast === 'stump' ? juryMesh(paint) : undefined;
  if (jury) jury.parent = mesh;
  const lamp = createFlames(scene, [[0, 2.1, -1.96]], 0.9);
  lamp.mesh.parent = mesh;
  return {
    update(b) {
      const shown = b.opacity > 0.01 && b.rangeM < SMALL_M;
      mesh.setEnabled(shown);
      if (!shown) return;
      mesh.visibility = b.opacity;
      jury?.setEnabled(b.exit === 'leave');
      settle(mesh, sampler, b, -0.05, 0.85);
      lamp.update(b.night, flicker(b));
    },
    hide: () => mesh.setEnabled(false),
    dispose() {
      lamp.dispose();
      jury?.dispose();
      mesh.dispose();
    },
  };
}

function plumeActor(part: PlumePart, { scene }: Host): Actor {
  const plume = createPlume(scene, part);
  return {
    update(b) {
      const { wind, whiteLight, camera } = b.ctx;
      const push = -Math.min(0.75, (wind?.speedMs ?? 4) / 15);
      const from = wind?.fromRad ?? 0;
      plume.update(
        b,
        part.y,
        flicker(b),
        { x: push * Math.sin(from), z: push * Math.cos(from) },
        camera.globalPosition,
        whiteLight ?? Vector3.OneReadOnly,
        0.62 * b.opacity,
        b.night,
      );
    },
    hide: () => undefined,
    dispose: () => plume.dispose(),
  };
}

/** The painted boat at the size of the hull that did not arrive, so that nobody is sent to empty water. */
function standIn(part: ShipPart, { sampler }: Host, paint: StandardMaterial) {
  const mesh = boatMesh({ people: [], mast: 'whole' }, paint);
  mesh.scaling.setAll(HULLS[part.hull]!.lengthM / 5.6);
  return {
    update(b: Beat, opacity: number, gone: number) {
      const shown = opacity > 0 && gone < 1;
      mesh.setEnabled(shown);
      if (!shown) return;
      mesh.visibility = opacity;
      settle(mesh, sampler, b, 17 * gone ** 2.2, 0.6);
      if (!part.aground) return;
      Quaternion.RotationYawPitchRollToRef(b.heading, -part.aground.pitch, part.aground.list, mesh.rotationQuaternion!);
      mesh.position.y = -17 * gone ** 2.2;
    },
    mesh,
  };
}

/** A ship of the fleet's own models. She comes when her model has loaded; the rest of the scene does not wait. */
function shipActor(part: ShipPart, id: string, host: Host, paint: StandardMaterial): Actor {
  const { scene, ocean, sampler } = host;
  const place = { pos: { x: 0, z: 0 }, headingRad: 0, speedMs: 0, afloat: false };
  let ship: ShipVisual | undefined,
    buoyancy: ReturnType<typeof createBuoyancy> | undefined,
    crowd: Mesh | undefined,
    unregister: (() => void) | undefined,
    stand: ReturnType<typeof standIn> | undefined,
    quality: QualityPreset | undefined,
    disposed = false,
    /** Failed loads so far, and when to ask again once one has failed. */
    failed = 0,
    waiting = false,
    askAt = NaN,
    seen: Hull = 'coming',
    since = NaN,
    born = NaN,
    shownAt = -1;
  const load = () =>
    loadLabShip(scene, {
      id: part.hull,
      instanceId: 'story-' + id,
      quality: host.quality(),
      traffic: true,
      ...(part.rig && { rig: part.rig }),
      ...(part.livery && { livery: part.livery }),
      assetBaseUrl: host.assetBaseUrl,
    }).then(arrived, (error: unknown) => {
      if (disposed) return;
      if (!failed++) console.warn('A ship of this story could not be drawn yet', error);
      waiting = true;
    });
  /** A new preset, or a hull that has just come. */
  function suit(loaded: ShipVisual) {
    const now = host.quality();
    if (now === quality) return;
    const crew = part.crowd && (now === 'low' ? Math.ceil(part.crowd / 2) : part.crowd);
    if (crew && (!crowd || (now === 'low') !== (quality === 'low'))) {
      crowd?.dispose();
      crowd = crowdMesh(crew, loaded.spec, paint);
      crowd.parent = loaded.root;
      shownAt = -1;
    }
    quality = now;
    loaded.setQuality(now);
    buoyancy?.setQuality?.(now);
  }
  function arrived(loaded: ShipVisual) {
    if (disposed) return loaded.dispose();
    ship = loaded;
    loaded.root.setEnabled(false);
    buoyancy = createBuoyancy(loaded.spec, sampler, HULLS[part.hull]);
    // A hull that lies in the water keeps it out of her hold. A wreck does not.
    if (!part.aground)
      unregister = ocean.addWakeSource({
        get pose() {
          return place.afloat ? loaded.pose : undefined;
        },
        afloat: () => place.afloat,
        position: () => place.pos,
        headingRad: () => place.headingRad,
        speedMs: () => place.speedMs,
        lengthM: loaded.spec.lengthM,
        beamM: loaded.spec.beamM,
      });
  }
  void load();
  return {
    update(b) {
      const { ctx } = b;
      const gone = going(b, 34);
      if (waiting) {
        waiting = false;
        askAt = ctx.timeSec + (AGAIN_SEC[failed - 1] ?? Infinity);
      }
      if (ctx.timeSec >= askAt) {
        askAt = NaN;
        void load();
      }
      if (Number.isNaN(since)) since = ctx.timeSec;
      if (!ship || !buoyancy) {
        if (failed || ctx.timeSec - since > SLOW_SEC) {
          stand ??= standIn(part, host, paint);
          stand.update(b, b.opacity, gone);
          seen = stand.mesh.isEnabled() ? 'stand-in' : 'gone';
        }
        return;
      }
      suit(ship);
      if (Number.isNaN(born)) born = ctx.timeSec;
      const come = ctx.reducedMotion ? 1 : ramp(0, FADE_SEC, ctx.timeSec - born);
      const opacity = Math.round(20 * b.opacity * come) / 20;
      const shown = opacity > 0 && gone < 1;
      place.afloat = shown;
      seen = shown ? 'drawn' : gone < 1 && !b.exit ? 'coming' : 'gone';
      // The painted boat goes once the hull can be seen, so that the water is never empty between the two.
      if (stand && come < 0.5) {
        stand.update(b, b.opacity, gone);
        if (stand.mesh.isEnabled()) seen = 'stand-in';
      } else {
        stand?.mesh.dispose();
        stand = undefined;
      }
      ship.root.setEnabled(shown);
      if (!shown) return;
      if (opacity !== shownAt) {
        shownAt = opacity;
        for (const mesh of ship.root.getChildMeshes(false)) mesh.visibility = opacity;
      }
      place.pos = { x: b.x, z: b.z };
      place.headingRad = b.heading;
      place.speedMs = b.exit === 'leave' ? 3.4 * ramp(0, 9, b.after) : 0;
      const wind = ctx.wind ?? { fromRad: 0, speedMs: 4 };
      const relative = wind.fromRad - b.heading;
      if (part.aground) {
        const { downM, list, pitch } = part.aground;
        // The swell works at her: a slow shudder, never a lift.
        const work = ctx.reducedMotion
          ? 0
          : Math.sin(ctx.timeSec * 0.71) * 0.6 + Math.sin(ctx.timeSec * 1.13 + 1) * 0.4;
        ship.applyPose({
          pos: place.pos,
          headingRad: b.heading,
          heaveM: -downM + 0.05 * work - 17 * gone ** 2.2,
          rollRad: list + 0.012 * work + 0.55 * ramp(0, 1, gone),
          pitchRad: pitch + 0.006 * work + 0.42 * Math.sin(Math.PI * Math.min(1, gone * 0.9)),
        });
      } else
        ship.applyPose(
          buoyancy.step(ctx.dtSec, ctx.timeSec, {
            pos: place.pos,
            headingRad: b.heading,
            speedMs: place.speedMs,
            windHeelRad: 0,
            loadFraction: 0.5,
          }),
        );
      ship.updateRig(ctx, {
        rudder: 0,
        damageFraction: part.wear ?? 0,
        reducedMotion: !!ctx.reducedMotion || !!part.aground,
        apparentWindRelRad: relative,
        apparentWindSpeedMs: wind.speedMs,
        sails: b.exit === 'leave' ? 'full' : part.sails,
        sailFill: b.exit === 'leave' ? 0.8 * ramp(0, 5, b.after) : part.sails === 'furled' ? 0 : 0.3,
        speedMs: place.speedMs,
        lightsOn: b.night > 0.3 && !part.aground,
      });
      crowd?.setEnabled(b.rangeM < 420);
    },
    hide() {
      place.afloat = false;
      ship?.root.setEnabled(false);
      stand?.mesh.setEnabled(false);
    },
    hull: () =>
      seen === 'drawn' &&
      !ship?.root
        .getChildMeshes(false)
        .some((m) => /_Hull$/.test(m.name) && m.getTotalVertices() > 0 && m.isVisible && m.isEnabled())
        ? 'coming'
        : seen,
    dispose() {
      disposed = true;
      unregister?.();
      stand?.mesh.dispose();
      crowd?.dispose();
      ship?.dispose();
    },
  };
}

const build = (part: Part, id: string, host: Host, paint: StandardMaterial): Actor =>
  part.kind === 'ship'
    ? shipActor(part, id, host, paint)
    : part.kind === 'boat'
      ? boatActor(part, host, paint)
      : part.kind === 'plume'
        ? plumeActor(part, host)
        : floatActor(part, host, paint);

/** The scene of the story that waits here (docs/quest-presence.md). Scenery only: the server and the rules know nothing of it. */
export function createStoryScene(host: Host) {
  let set:
    | {
        tale: Tale;
        toward: number;
        since: number;
        chosen: number;
        actors: { part: Part; actor: Actor }[];
        paint: StandardMaterial;
      }
    | undefined;
  function strike() {
    if (!set) return;
    for (const { actor } of set.actors) actor.dispose();
    set.paint.dispose();
    host.ocean.setChurn?.(SURF_SLOT, 0, 0, 0, 0);
    set = undefined;
  }
  function raise(tale: Tale, pos: Vec2, timeSec: number) {
    const staging = stagings[tale.id];
    if (!staging) return;
    const paint = rescuePaint(host.scene);
    set = {
      tale,
      toward: Math.atan2(pos.x - tale.at.x, pos.z - tale.at.z),
      since: timeSec,
      // Decided before it was drawn: there is nothing left to play.
      chosen: tale.choice ? timeSec - OVER_SEC : NaN,
      actors: staging.parts.map((part, i) => ({ part, actor: build(part, tale.id + i, host, paint) })),
      paint,
    };
  }
  return {
    /** How high the sign over it hangs. */
    signM: (id: string) => stagings[id]?.signM ?? 7,
    inspect: () =>
      set && {
        id: set.tale.id,
        choice: set.tale.choice,
        parts: set.actors.length,
        hulls: set.actors.flatMap(({ actor }) => (actor.hull ? [actor.hull()] : [])),
      },
    update(ctx: FrameContext, tale: Tale | undefined, pos: Vec2, origin: Vec2) {
      if (!tale || tale.id !== set?.tale.id || tale.at.x !== set.tale.at.x || tale.at.z !== set.tale.at.z) {
        strike();
        if (tale) raise(tale, pos, ctx.timeSec);
      }
      if (!set || !tale) return;
      if (tale.choice && Number.isNaN(set.chosen)) set.chosen = ctx.timeSec;
      set.tale = tale;
      const { at } = tale;
      const c = Math.cos(set.toward),
        s = Math.sin(set.toward);
      const eye = ctx.camera.globalPosition;
      const night = ctx.lampLevel ?? 0;
      const shown = ctx.reducedMotion ? 1 : ramp(0, FADE_SEC, ctx.timeSec - set.since);
      const after = Number.isNaN(set.chosen) ? 0 : ctx.timeSec - set.chosen;
      for (const { part, actor } of set.actors) {
        if (part.since && !(tale.choice && part.since.includes(tale.choice))) {
          actor.hide();
          continue;
        }
        const exit = tale.choice ? part.after?.[tale.choice] : undefined;
        const heading = set.toward + (part.turn ?? 0);
        // She gathers way over nine seconds, then keeps it.
        const speed = part.kind === 'ship' ? 3.4 : 1.5;
        const run = exit === 'leave' ? speed * (after < 9 ? (after * after) / 18 : after - 4.5) : 0;
        const x = at.x + part.x * c + part.z * s + run * Math.sin(heading) - origin.x,
          z = at.z - part.x * s + part.z * c + run * Math.cos(heading) - origin.z;
        actor.update({
          ctx,
          x,
          z,
          heading,
          opacity:
            shown *
            (exit === 'taken' ? 1 - ramp(0, 2.4, after) : 1) *
            (1 - ramp(900, 1200, run)) *
            (ctx.reducedMotion && (exit === 'taken' || exit === 'leave') ? 0 : 1),
          after,
          exit,
          night,
          rangeM: Math.hypot(eye.x - x, eye.z - z),
        });
      }
      const surf = stagings[tale.id]!.surf;
      if (surf) {
        const [radius, strength, beyond = 0] = surf;
        host.ocean.setChurn?.(
          SURF_SLOT,
          at.x - beyond * s - origin.x,
          at.z - beyond * c - origin.z,
          radius,
          strength * shown,
        );
      }
    },
    dispose: strike,
  };
}
export type StoryScene = ReturnType<typeof createStoryScene>;
