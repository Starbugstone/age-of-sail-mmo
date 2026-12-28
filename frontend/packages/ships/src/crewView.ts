import { Constants } from '@babylonjs/core/Engines/constants';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Buffer, VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import {
  ramp,
  type CrewActivity,
  type CrewInspection,
  type CrewLod,
  type RigState,
  type ShipVisualSpec,
  type SkipperLook,
  type Vec3,
} from '@aos/contracts';
import {
  atHandspike,
  boardingStation,
  boardingWalk,
  clearOfSweeps,
  crowded,
  GIVE_WAY,
  crewActivity,
  deckBalance,
  railPin,
  type CapstanDeck,
  type DeckStation,
} from './crew';
import { castHand, dressCaptain, helmGear, TOOLS, writeDyes, type Outfit } from './crewCast';
import { CREW_TEXELS, CrewMaterial } from './crewMaterial';
import { createSailingWatch } from './crewPatrol';
import * as poses from './crewPoses';
import { createCrewShade } from './crewShade';
import { copyStance, createStance, JOINT_FLOATS, joint, mixStance, solveFigure, type Stance } from './figure';
import { tread } from './gait';
import { rushStation, rushWalk } from './rushCrew';
import helm from './wardrobe.json';
import type { ShipLamps } from './shipLamps';
import type { SweepGrip } from './sweeps';
import { vesselPhase } from './cloth';
import { musterCrew, VERTEX_BYTES, type Wardrobe } from './wardrobe';

export interface CrewOptions {
  readonly root: TransformNode;
  readonly spec: ShipVisualSpec & { crewStations: readonly DeckStation[]; capstanDeck: CapstanDeck };
  readonly wardrobe: Wardrobe;
  /** Resolved address of crew-cloth.png. */
  readonly clothUrl: string;
  readonly vesselId: string;
  readonly watch: ReadonlyMap<DeckStation, DeckStation>;
  readonly captainAshore?: boolean;
  readonly lamps: ShipLamps;
}

/** Seconds a man takes to leave one job for the next, before any steps. */
const SETTLE_SEC = 0.42;
/** At the distant band's range a 24th of a second of any movement is about a pixel. */
const DISTANT_STEP_SEC = 1 / 24;

interface Hand {
  readonly station: DeckStation;
  readonly seed: number;
  readonly phase: number;
  outfit: Outfit;
  activity: CrewActivity;
  /** What he does and what he came from, blended on the simulation clock. */
  key: string;
  readonly shown: Stance;
  readonly before: Stance;
  since: number;
  settle: number;
  readonly line: poses.Line;
}

function turnTo(yaw: number, out: Float32Array, offset: number, at: Vec3, roll = 0) {
  // A fitting stands square to the deck: turn about the mast axis, or about its own spindle.
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  out[offset] = c * cr;
  out[offset + 1] = c * sr;
  out[offset + 2] = s;
  out[offset + 3] = at.x;
  out[offset + 4] = -sr;
  out[offset + 5] = cr;
  out[offset + 6] = 0;
  out[offset + 7] = at.y;
  out[offset + 8] = -s * cr;
  out[offset + 9] = -s * sr;
  out[offset + 10] = c;
  out[offset + 11] = at.z;
}

/** The watch on one ship: a sewn mesh for each camera band, posed through one small texture. */
export function createCrew(options: CrewOptions) {
  const { root, spec, wardrobe, vesselId, watch, captainAshore = false } = options;
  const scene = root.getScene();
  const tiller = spec.id === 'lateen-coaster';
  const captainAt = spec.crewStations.find((p) => p.job === 'captain')!;
  const [hx, hy, hz] = (tiller ? helm.helm.pintle : helm.helm.hub) as [number, number, number];
  const helmPivot = { x: captainAt.x + hx, y: captainAt.y + hy, z: captainAt.z + hz };
  const spindle = spec.anchors.capstan!;
  const deckhands = spec.crewStations.filter((p) => p.job !== 'captain');
  const shipSeed = vesselPhase(vesselId) / (2 * Math.PI);
  let look: SkipperLook | undefined;

  const hands: Hand[] = [...deckhands, ...(captainAshore ? [] : [captainAt])].map((station, i) => {
    const captain = station === captainAt;
    const phase = captain ? vesselPhase(vesselId + 'captain') : vesselPhase(vesselId + station.job) + i * 2.39996;
    let outfit = captain ? dressCaptain() : castHand(shipSeed, i);
    if (!captain) {
      const job = station.job === 'rail' || station.job === 'lookout' ? station.job : 'other';
      outfit = { ...outfit, parts: [...outfit.parts, ...TOOLS[job]] };
    }
    return {
      station,
      seed: (phase / (2 * Math.PI)) % 1,
      phase,
      outfit,
      activity: 'idle',
      key: '',
      shown: createStance(),
      before: createStance(),
      since: -Infinity,
      settle: 0,
      line: poses.createLine(),
    };
  });
  const sailingWatch = createSailingWatch(
    spec.id,
    deckhands,
    hands.slice(0, deckhands.length).map((h) => h.phase),
  );

  // Rows: one a man, one for the helm, one for each deckhand's line.
  const helmRow = hands.length,
    lineRow = helmRow + 1;
  const rows = lineRow + deckhands.length;
  const texels = new Float32Array(rows * CREW_TEXELS * 4);
  const rowAt = (row: number) => row * CREW_TEXELS * 4;
  const outfits = () => [...hands.map((h) => h.outfit), helmGear(tiller)];
  const paintRow = (row: number, who: Outfit) => writeDyes(texels, rowAt(row) + JOINT_FLOATS * helm.joints.length, who);
  outfits().forEach((who, row) => paintRow(row, who));

  const figures = RawTexture.CreateRGBATexture(
    texels,
    CREW_TEXELS,
    rows,
    scene,
    false,
    false,
    Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    Constants.TEXTURETYPE_FLOAT,
  );
  figures.name = 'Crew poses';
  const material = new PBRMaterial('Deck cloth', scene);
  const cloth = new Texture(options.clothUrl, scene, false, false);
  material.albedoTexture = cloth;
  material.metallic = 0;
  material.roughness = 0.88;
  // Coat skirts and collars show their lining.
  material.backFaceCulling = false;
  material.twoSidedLighting = true;
  const finish = new CrewMaterial(material, options.lamps);
  finish.figures = figures;

  // Boarders cross to another deck, so the box reaches past this one.
  const box = new BoundingInfo(
    new Vector3(-spec.beamM * 1.6, 0, -0.56 * spec.lengthM),
    new Vector3(spec.beamM * 1.6, captainAt.y + 3.4, 0.56 * spec.lengthM),
  );
  const bands = (['full', 'simple'] as const).map((lod) => {
    const mesh = new Mesh(lod === 'full' ? 'CrewNear' : 'CrewDistant', scene);
    mesh.parent = root;
    mesh.material = material;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    return { lod, mesh, sewn: undefined as Buffer | undefined };
  });
  const shade = createCrewShade(scene, hands.length);
  shade.mesh.parent = root;
  shade.mesh.setBoundingInfo(box);
  shade.mesh.setEnabled(false);

  /** Traffic seldom comes near, so each band is sewn the first time it is seen. */
  function sew(band: (typeof bands)[number]) {
    if (band.sewn) return;
    const { mesh } = band;
    const { vertices, indices } = musterCrew(
      wardrobe,
      outfits(),
      band.lod === 'simple',
      deckhands.map((_, i) => lineRow + i),
      helm.rope,
    );
    const engine = scene.getEngine();
    const buffer = (band.sewn = new Buffer(engine, vertices, false, VERTEX_BYTES, false, false, true));
    const attribute = (kind: string, offset: number, size: number, type: number, normalized: boolean) =>
      mesh.setVerticesBuffer(
        new VertexBuffer(engine, buffer, kind, {
          stride: VERTEX_BYTES,
          offset,
          size,
          type,
          normalized,
          useBytes: true,
        }),
      );
    attribute(VertexBuffer.PositionKind, 0, 3, VertexBuffer.FLOAT, false);
    attribute(VertexBuffer.NormalKind, 12, 3, VertexBuffer.BYTE, true);
    attribute(VertexBuffer.UVKind, 16, 2, VertexBuffer.UNSIGNED_SHORT, true);
    attribute('crewSkin', 20, 4, VertexBuffer.UNSIGNED_BYTE, false);
    attribute('crewDress', 24, 4, VertexBuffer.UNSIGNED_BYTE, false);
    mesh.setIndices(indices);
    mesh.setBoundingInfo(box);
  }
  function unpick() {
    for (const band of bands) {
      band.mesh.geometry?.dispose();
      band.sewn?.dispose();
      band.sewn = undefined;
    }
  }
  function dress(next: SkipperLook | undefined) {
    if (next === look || captainAshore) return;
    const captain = hands[hands.length - 1]!;
    const cut = (who: Outfit) => who.parts.join() + who.female;
    const outfit = dressCaptain(next);
    if (cut(outfit) !== cut(captain.outfit)) unpick();
    captain.outfit = outfit;
    look = next;
    paintRow(hands.length - 1, outfit);
    settled = false;
  }

  const target = createStance();
  const beat = { time: 0, seed: 0, calm: false, size: 1, brace: { x: 0, z: 0 }, wind: { x: 0, z: 0 } };
  const feet = createStance().feet;
  let active: CrewLod = 'hidden';
  let captainView = false;
  let last = -Infinity;
  /** What the picture depends on in reduced motion, as last posed. */
  const posed = { x: 0, z: 0, rudder: 0, angle: 0, damage: 0, netSide: 0 as RigState['netSide'], hauling: false };
  let settled = false;
  /** In reduced motion men stand still, so a pose holds until an order, the helm or the wind changes it. */
  function unchanged(time: number, rig: RigState, angle: number) {
    const { x, z } = beat.wind;
    const rudder = rig.rudder ?? 0,
      damage = Math.max(rig.damageFraction ?? 0, rig.priorDamageFraction ?? 0),
      hauling = time < (rig.haulUntilSec ?? -Infinity);
    if (
      settled &&
      Math.abs(x - posed.x) < 0.01 &&
      Math.abs(z - posed.z) < 0.01 &&
      Math.abs(rudder - posed.rudder) < 0.002 &&
      angle === posed.angle &&
      damage === posed.damage &&
      rig.netSide === posed.netSide &&
      hauling === posed.hauling
    )
      return true;
    Object.assign(posed, { x, z, rudder, angle, damage, netSide: rig.netSide, hauling });
    return false;
  }
  const task = { key: '', on: captainAt, leap: 0 };
  function doing(key: string, on: DeckStation, leap = 0) {
    task.key = key;
    task.on = on;
    task.leap = leap;
    return task;
  }

  /** Choose what one man does now and pose him for it. Returns the planks he stands on and his height above them. */
  function work(
    hand: Hand,
    i: number,
    rig: RigState,
    angle: number,
    grip: SweepGrip | undefined,
    patrol: ReturnType<typeof sailingWatch>[number],
  ) {
    const { station, line } = hand;
    const { calm, time } = beat;
    const party = rig.boarding;
    if (station.job === 'captain') {
      hand.activity = calm ? 'idle' : 'helm';
      poses.steer(target, station, beat, rig.rudder ?? 0, tiller, party?.rush?.bearingRad);
      return doing(party?.rush ? 'hail' : 'helm', station);
    }
    if (patrol) {
      hand.activity = 'patrol';
      poses.patrol(target, patrol, beat);
      return doing('patrol', patrol);
    }
    const atSweep = grip && grip.attendance > 0;
    if (party?.rush && !atSweep) {
      const on = rushStation(station, party, calm);
      if (on) {
        hand.activity = 'boarding';
        const caught = party.rush.latchedSec !== undefined;
        const { sec, steps } = rushWalk(station, party);
        const age = calm ? sec : party.age;
        const walk = tread(feet, (t) => rushStation(station, { ...party, age: t }, false)!, age, 0, sec, steps);
        if (station.job === 'lookout') poses.signal(target, on, beat, caught, walk, feet);
        else if (caught && station.job === 'capstan' && age >= sec) {
          const yaw = (on.yaw * Math.PI) / 180;
          poses.haul(
            target,
            on,
            beat,
            { x: on.x + 1.3 * Math.sin(yaw), y: on.y + 0.55, z: on.z + 1.3 * Math.cos(yaw) },
            line,
          );
          return doing('grapnel', on);
        } else poses.board(target, on, beat, walk, age < sec ? feet : undefined, 0, caught ? 1 : 0.55);
        return doing('rush', on);
      }
    }
    if (party && !party.rush && i < 4) {
      hand.activity = 'boarding';
      const on = boardingStation(station, party, i, calm);
      const { start, sec, steps, leap } = boardingWalk(station, party, i, calm);
      const running = !calm && party.age < start + sec;
      const walk = running
        ? tread(
            feet,
            (t) => boardingStation(station, { ...party, age: t }, i, false),
            party.age,
            start,
            start + sec,
            steps,
          )
        : undefined;
      const crossing = calm ? 0 : Math.sin(Math.PI * leap);
      poses.board(target, on, beat, walk, walk && feet, crossing, party.age > 2.6 ? 1 : 0.35);
      return doing('boarding', on, crossing > 0 || on.y > station.y + 1.2 ? crossing : 0);
    }
    const damage = Math.max(rig.damageFraction ?? 0, rig.priorDamageFraction ?? 0);
    const activity = (hand.activity = atSweep
      ? 'rowing'
      : crewActivity(
          station.job,
          time < (rig.haulUntilSec ?? -Infinity),
          rig.weighRemainingSec !== undefined,
          calm,
          rig.netSide === Math.sign(station.x),
          damage,
          station.z < 0,
        ));
    const pin = station.job === 'rail' ? railPin(spec.id, station) : undefined;
    switch (activity) {
      case 'rowing': {
        const seat = watch.get(station)!;
        const from =
          angle && station.job === 'capstan' ? atHandspike(station, spindle.z, spec.capstanDeck, angle) : station;
        const route = (a: number) => sweepPassage(from, seat, grip!, a);
        const on = route(grip!.attendance);
        const steps = Math.max(2, Math.round(Math.hypot(grip!.x - from.x, grip!.z - from.z) / 0.55));
        const walk = tread(feet, route, grip!.attendance, 0, 1, steps);
        poses.row(target, on, beat, grip!, grip!.attendance, walk, feet);
        return doing('rowing', on);
      }
      case 'capstan': {
        const route = (a: number) => atHandspike(station, spindle.z, spec.capstanDeck, -a);
        const on = route(-angle);
        const round = Math.hypot(station.x, station.z - spindle.z) * 2 * Math.PI;
        const walk = tread(feet, route, -angle, 0, 2 * Math.PI, Math.round(round / 0.5));
        poses.heave(target, on, beat, spindle, walk, feet);
        return doing('capstan', on);
      }
      case 'lookout':
        poses.lookout(target, station, beat);
        break;
      case 'coiling': {
        const aside = !!party && !party.rush && crowded(station, party);
        const on = clearOfSweeps(station, spec.beamM, aside ? GIVE_WAY : 0.4);
        poses.coil(target, on, beat, pin!, line);
        return doing(aside ? 'aside' : activity, on);
      }
      case 'hauling': {
        const on = clearOfSweeps(station, spec.beamM, 0.52);
        poses.haul(target, on, beat, pin!, line);
        return doing(activity, on);
      }
      case 'haul net': {
        const on = clearOfSweeps(station, spec.beamM, 0.36);
        poses.haulNet(target, on, beat, pin!, line);
        return doing(activity, on);
      }
      case 'securing': {
        const on = clearOfSweeps(station, spec.beamM, 0.5);
        poses.caulk(target, on, beat);
        return doing(activity, on);
      }
      default:
        if (station.job === 'lookout') poses.lookout(target, station, beat);
        else poses.standEasy(target, station, beat);
    }
    return doing(activity, station);
  }

  return {
    // Stand just ahead of the face so the collar stays clear when looking down.
    helmEye: {
      x: captainAt.x,
      y: captainAt.y + helm.pivots.head[1]! + 0.115,
      z: captainAt.z + helm.pivots.head[2]! + 0.1,
    },
    /** For the ship's own lanterns, which light a fixed list of meshes. */
    meshes: [...bands.map((b) => b.mesh), shade.mesh],
    update(
      lod: CrewLod,
      time: number,
      rig: RigState,
      calm: boolean,
      angle: number,
      roll: number,
      pitch: number,
      grips?: ReadonlyMap<DeckStation, SweepGrip>,
    ) {
      const recalled = calm || !!rig.boarding || !!grips || rig.weighRemainingSec !== undefined;
      const patrols = sailingWatch(time, rig.sails, recalled, lod !== 'hidden');
      if (lod !== 'hidden') {
        dress(rig.skipper);
        for (const band of bands) if (band.lod === lod) sew(band);
      }
      const shown = lod === active;
      if (!shown) {
        for (const band of bands) band.mesh.setEnabled(band.lod === lod);
        shade.mesh.setEnabled(lod === 'full');
      }
      active = lod;
      if (lod === 'hidden') return;
      const sameView = shown && captainView === !!rig.captainView;
      captainView = !!rig.captainView;
      if (lod === 'simple' && sameView && time > last && time - last < DISTANT_STEP_SEC) return;
      const breeze = Math.min(1.5, rig.apparentWindSpeedMs / 11);
      beat.time = time;
      beat.calm = calm;
      beat.brace = deckBalance(roll, pitch, calm);
      beat.wind.x = -Math.sin(rig.apparentWindRelRad) * breeze;
      beat.wind.z = -Math.cos(rig.apparentWindRelRad) * breeze;
      Object.assign(finish.wind, beat.wind, { clock: calm ? 0 : time % 1000 });
      const still = calm && !rig.boarding && !grips;
      if (still && unchanged(time, rig, angle) && sameView) return;
      settled = still;
      // A jump of the clock is a new scene, not a change of work.
      const jumped = calm || time < last || time - last > 1;
      last = time;
      for (let i = 0; i < hands.length; i++) {
        const hand = hands[i]!;
        beat.seed = hand.seed;
        beat.size = hand.outfit.size;
        hand.line.radius = 0;
        const { key, on, leap } = work(hand, i, rig, angle, grips?.get(hand.station), patrols[i]);
        if (key !== hand.key) {
          hand.key = key;
          hand.since = jumped ? -Infinity : time;
          copyStance(hand.before, hand.shown);
          const gap = Math.max(
            Math.hypot(target.feet.port.x - hand.before.feet.port.x, target.feet.port.z - hand.before.feet.port.z),
            Math.hypot(target.root.x - hand.before.root.x, target.root.z - hand.before.root.z),
          );
          hand.settle = SETTLE_SEC + Math.min(1.2, 0.9 * gap);
        } else if (jumped) hand.since = -Infinity;
        const t = (time - hand.since) / hand.settle;
        if (t < 1) changeOver(hand.shown, hand.before, target, t);
        else copyStance(hand.shown, target);
        solveFigure(hand.shown, hand.outfit.size, texels, rowAt(i), captainView && hand.station === captainAt);
        if (lod === 'full') shade.place(i, hand.shown, on, leap);
        if (i < deckhands.length) {
          const row = rowAt(lineRow + i);
          const { nodes, radius } = hand.line;
          const thick = t < 1 ? radius * ramp(0.6, 1, t) : radius;
          for (let k = 0; k < nodes.length; k++) {
            const p = nodes[k]!;
            texels[row + 4 * k] = p.x;
            texels[row + 4 * k + 1] = p.y;
            texels[row + 4 * k + 2] = p.z;
            texels[row + 4 * k + 3] = thick;
          }
        }
      }
      poseHelm(rig.rudder ?? 0);
      figures.update(texels);
      if (lod === 'full') shade.upload();
    },
    inspect(): CrewInspection {
      const activities = active === 'hidden' ? [] : hands.map((h) => h.activity);
      return { lod: active, count: activities.length, activities };
    },
    /** Solved joints of the men on deck, for tests. */
    texels,
    hands: hands as readonly Readonly<Pick<Hand, 'station' | 'outfit' | 'activity' | 'shown' | 'line'>>[],
    dispose() {
      unpick();
      for (const band of bands) band.mesh.dispose();
      shade.mesh.dispose(false, true);
      figures.dispose();
      material.dispose();
      cloth.dispose();
    },
  };

  function poseHelm(rudder: number) {
    const row = rowAt(helmRow);
    const at = (name: 'post' | 'wheel' | 'tiller') => row + JOINT_FLOATS * joint(name);
    turnTo(0, texels, at('post'), captainAt);
    if (tiller) turnTo(-poses.TILLER_TRAVEL * rudder, texels, at('tiller'), helmPivot);
    else turnTo(0, texels, at('wheel'), helmPivot, poses.WHEEL_TRAVEL * rudder);
  }
}

/** Walk from the last station to the sweep, following the sheer between two known plank heights. */
function sweepPassage(from: DeckStation, seat: DeckStation, grip: SweepGrip, a: number): DeckStation {
  const turn = ((seat.yaw - from.yaw + 540) % 360) - 180;
  const dx = grip.x - from.x,
    dz = grip.z - from.z;
  const landing = seat.y + seat.slopeX * (grip.x - seat.x) + seat.slopeZ * (grip.z - seat.z);
  const climb = landing - from.y;
  const startSlope = from.slopeX * dx + from.slopeZ * dz;
  const endSlope = seat.slopeX * dx + seat.slopeZ * dz;
  return {
    ...seat,
    x: from.x + dx * a,
    y: from.y + climb * a + a * (1 - a) * ((1 - a) * (startSlope - climb) + a * (climb - endSlope)),
    z: from.z + dz * a,
    yaw: from.yaw + turn * a,
  };
}

/** Step from one job to the next: the feet lift one after the other while the body leads. */
function changeOver(out: Stance, a: Stance, b: Stance, t: number) {
  mixStance(out, a, b, ramp(0, 1, t));
  // Both hands let go in between, so that a fist never flips from one bar to the next.
  for (const side of ['left', 'right'] as const) out[side].hold *= (1 - 2 * ramp(0, 1, t)) ** 2;
  for (const [side, from, to] of [
    ['port', 0, 0.6],
    ['starboard', 0.4, 1],
  ] as const) {
    const p = a.feet[side],
      q = b.feet[side],
      foot = out.feet[side];
    const u = ramp(from, to, t);
    const step = Math.hypot(q.x - p.x, q.z - p.z);
    foot.x = p.x + (q.x - p.x) * u;
    foot.z = p.z + (q.z - p.z) * u;
    foot.y = p.y + (q.y - p.y) * u + 4 * u * (1 - u) * Math.min(0.09, 0.3 * step);
    foot.pitch = p.pitch + (q.pitch - p.pitch) * u;
  }
}
