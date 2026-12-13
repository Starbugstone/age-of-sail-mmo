import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Matrix } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import {
  angleDelta,
  clamp,
  TAU,
  type FrameContext,
  type ShipMotionState,
  type ShipVisualSpec,
  type Vec2,
  type WaveSampler,
} from '@aos/contracts';
import { Paint, lantern, paintBoat, paintWreckage, staffZ } from './distressBoat';
import { boardingStation, createDeckGroup, createPassengers, prepareWaiting, rescuePaint } from './distressPassengers';
import { createHeavingLine } from './distressLine';

type Ship = Pick<ShipMotionState, 'pos' | 'headingRad'>;
type Size = Pick<ShipVisualSpec, 'lengthM' | 'beamM'>;

function ease(a: number, b: number, x: number) {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

function signal(finish: StandardMaterial) {
  const b = new Paint();
  const nx = 8,
    ny = 5;
  // Duplicate vertices at the quartering so the torn bunting keeps its sharp colour breaks.
  const layout: number[] = [];
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 2; col++) {
      for (let j = 0; j <= ny; j++)
        for (let i = 0; i <= nx; i++) {
          const u = (col + i / nx) / 2,
            v = (row + j / ny) / 2;
          const k = b.vertex([0, 0, 0], row === col ? 0xf32f16 : 0xfff1c1, 0.89 + 0.11 * Math.cos(21 * u + v));
          layout.push(u, v);
          if (i && j) b.quad(k - nx - 2, k - nx - 1, k, k - 1);
        }
    }
  function billow(t: number) {
    for (let i = 0, k = 0; i < layout.length; i += 2) {
      const u = layout[i]!,
        v = layout[i + 1]!;
      const phase = 10 * u - 4.1 * t + v * 1.72;
      b.xyz[k++] = u * (0.21 * Math.sin(phase) + 0.056 * Math.cos(phase * 2.7));
      b.xyz[k++] = -1.23 * v - 0.18 * Math.sin(Math.PI * u) + 0.094 * u * Math.cos(phase);
      b.xyz[k++] = -2.48 * u + u ** 10 * (0.23 + 0.19 * Math.sin(46 * v) + 0.06 * Math.cos(v * 20));
    }
  }
  billow(0);
  const flag = b.mesh('quartering', finish, true);
  flag.position.set(0, 4.52, staffZ);
  const normals = new Float32Array(b.xyz.length);
  let last = 0;
  return {
    flag,
    update(time: number) {
      if (last === time) return;
      last = time;
      billow(time);
      VertexData.ComputeNormals(b.xyz, b.triangles, normals);
      flag.updateVerticesData(VertexBuffer.PositionKind, b.xyz);
      flag.updateVerticesData(VertexBuffer.NormalKind, normals);
    },
  };
}

function createLight(scene: Scene) {
  const brass = new StandardMaterial('rescue lamp', scene);
  brass.specularColor.setAll(0);
  const glass = new Paint();
  glass.turn(0, 0, [
    [-0.146, 0.13, 0.13, 0xff9827],
    [0.028, 0.16, 0.16, 0xffe6a3],
    [0.146, 0.14, 0.14, 0xffb534],
  ]);
  const core = glass.mesh('lantern glass', brass);
  core.position.set(...lantern);
  const light = new StandardMaterial('lamplight', scene);
  light.disableLighting = true;
  light.backFaceCulling = false;
  light.alphaMode = Constants.ALPHA_ADD;
  light.emissiveColor.set(1, 0.48, 0.09);
  const glow = new Paint();
  glow.vertex([0, 0, 0], 0xffffff);
  const n = 20;
  for (const [radius, opacity] of [
    [0.21, 0.71],
    [0.48, 0.22],
    [1.18, 0],
  ] as const) {
    for (let i = 0; i < n; i++) {
      const a = (TAU * i) / n;
      const k = glow.vertex([radius * Math.sin(a), radius * Math.cos(a), 0], 0xffffff, 1, opacity);
      const next = i === n - 1 ? k - n + 1 : k + 1;
      if (k <= n) glow.triangles.push(0, k, next);
      else glow.quad(k - n, next - n, next, k);
    }
  }
  const halo = glow.mesh('rescue lantern glow', light);
  halo.hasVertexAlpha = true;
  halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
  return {
    core,
    halo,
    update(level: number, distance: number) {
      brass.emissiveColor.set(0.14 + level, 0.07 + 0.62 * level, 0.01 + 0.16 * level);
      halo.setEnabled(level > 0.01);
      if (level > 0.01) {
        core.computeWorldMatrix(true);
        halo.position.copyFrom(core.getAbsolutePosition());
        halo.scaling.setAll(1 + ease(65, 400, distance) * 1.6);
        light.alpha = 0.84 * level;
      }
    },
    dispose() {
      halo.dispose();
      light.dispose();
      brass.dispose();
    },
  };
}

const wreckOffsets = [
  [5, 4],
  [-6, -1.8],
  [2, -7],
] as const;
function buildDetail(root: TransformNode, paint: StandardMaterial) {
  const hull = paintBoat(false).mesh('clinker boat', paint);
  hull.parent = root;
  const passengers = createPassengers(root, paint);
  const line = createHeavingLine(root.getScene());
  const wreck = wreckOffsets.map((_, i) => paintWreckage(i).mesh('flotsam ' + i, paint));
  return { hull, passengers, line, wreck };
}

function build(scene: Scene) {
  const root = new TransformNode('rescue boat', scene);
  const paint = rescuePaint(scene);
  const distant = paintBoat(true).mesh('distant boat', paint);
  const cloth = signal(paint);
  const lamp = createLight(scene);
  for (const part of [distant, cloth.flag, lamp.core]) part.parent = root;
  let detail: ReturnType<typeof buildDetail> | undefined;
  return {
    root,
    paint,
    distant,
    cloth,
    lamp,
    detail(close: boolean) {
      if (close) detail ??= buildDetail(root, paint);
      return detail;
    },
    dispose() {
      detail?.passengers.dispose();
      root.dispose();
      detail?.line.dispose();
      if (detail) for (const piece of detail.wreck) piece.dispose();
      lamp.dispose();
      paint.dispose();
    },
  };
}

/** A cosmetic tender. Site, ship and transfer time remain under the simulation's control. */
export function createDistressView(scene: Scene, waves: WaveSampler, restoredSide?: -1 | 1) {
  let model: ReturnType<typeof build> | undefined;
  let deck: ReturnType<typeof createDeckGroup> | undefined;
  let side = restoredSide;
  let turn: number | undefined;
  let previousSite: Vec2 | undefined;
  let released: Ship | undefined;
  let lastProgress = 0;
  let slip: { from: number; time: number } | undefined;
  const inverse = new Matrix(),
    shipToBoat = new Matrix();

  function reset(aboard = false) {
    if (!aboard) side = undefined;
    turn = previousSite = released = slip = undefined;
    lastProgress = 0;
  }
  const height = (x: number, z: number, t: number) => waves.heightAt?.(x, z, t) ?? waves.sample(x, z, t).height;

  return {
    get receivingSide() {
      return side;
    },
    get target(): Vec2 | null {
      return model?.root.isEnabled() ? model.root.position : null;
    },
    update(
      ctx: FrameContext,
      mark: Vec2 | null | undefined,
      ship: Ship,
      size: Size,
      recovery: number,
      shipRoot: TransformNode,
      aboardAgeSec?: number,
    ) {
      const aboard = aboardAgeSec !== undefined && aboardAgeSec >= 0;
      if (deck && (!aboard || deck.mesh.parent !== shipRoot)) {
        deck.dispose();
        deck = undefined;
      }
      if (aboard) {
        side ??= 1;
        const eye = ctx.camera.globalPosition;
        const visible = Math.hypot(eye.x - ship.pos.x, eye.y, eye.z - ship.pos.z) < 220;
        if (visible) deck ??= createDeckGroup(shipRoot, size, side);
        deck?.mesh.setEnabled(visible);
      }
      const age = aboard && aboardAgeSec < 5 ? aboardAgeSec : undefined;
      const site = age !== undefined ? previousSite : aboard ? undefined : mark;
      if (!site || Math.hypot(site.x - ship.pos.x, site.z - ship.pos.z) > 850) {
        model?.dispose();
        model = undefined;
        reset(aboard);
        return;
      }
      previousSite = site;
      model ??= build(scene);
      const { root, distant, cloth, lamp, paint } = model;
      const t = ctx.timeSec,
        idle = ctx.reducedMotion ? 0 : t;
      // The line can slip even after the first survivor has started climbing. Ease back to the mark,
      // including when a second throw starts before the boat has settled.
      if (!slip && recovery < lastProgress && age === undefined) slip = { from: lastProgress, time: t };
      lastProgress = recovery;
      const returning = slip ? slip.from * (1 - ease(0, 3 * slip.from, t - slip.time)) : 0;
      if (returning <= recovery) slip = undefined;
      const progress = age === undefined ? Math.max(recovery, returning) : 1;
      const opacity = 1 - ease(3.5, 5, age ?? 0);
      paint.alpha = opacity;
      lamp.core.visibility = lamp.halo.visibility = opacity;
      const dx = site.x - ship.pos.x,
        dz = site.z - ship.pos.z;
      const s = Math.sin(ship.headingRad),
        c = Math.cos(ship.headingRad);
      const across = dx * c - dz * s,
        along = dx * s + dz * c;
      // Remember the receiving side through a bow-on pass, even if the helm crosses the mark.
      const beam = size.beamM / 2;
      const end = size.lengthM / 2;
      const haul = ease(0.115, 0.565, progress);
      // Start easing around the bow before the line can be thrown from directly ahead.
      const guardAt = (z: number) => 1 - ease(end + 5, end + 32, Math.abs(z));
      const nearEnd = guardAt(along);
      if (!progress && (!nearEnd || Math.abs(across) > beam + 7)) side = undefined;
      const bearing = across < 0 ? -1 : 1;
      if (progress || (nearEnd && Math.abs(across) < beam + 6)) side ??= bearing;
      const receiving = side ?? bearing;
      const rest = 0.63 + 0.078 * Math.sin(idle * 0.52);
      // Crossing the opposite bearing must not reverse a half-finished turn.
      const delta = angleDelta(rest, ship.headingRad);
      if (!haul) turn = undefined;
      else if (turn === undefined) turn = delta;
      else turn += angleDelta(turn, delta);
      let yaw = rest + (turn ?? 0) * haul;
      const station = boardingStation(size);
      let zLocal = along * (1 - haul) + station * haul;
      let xLocal = across * (1 - haul) + receiving * (beam + 1.94) * haul;
      if (age === undefined) released = undefined;
      else {
        // Cast off in world space so the empty tender cannot follow a departing ship.
        released ??= { pos: { ...ship.pos }, headingRad: ship.headingRad };
        const drift = ctx.reducedMotion ? 0 : age * ease(0, 1.4, age);
        const heading = released.headingRad;
        const out = receiving * (beam + 1.94 + drift * 0.74),
          aft = station - drift * 0.42;
        const rx = released.pos.x + Math.cos(heading) * out + Math.sin(heading) * aft - ship.pos.x;
        const rz = released.pos.z - Math.sin(heading) * out + Math.cos(heading) * aft - ship.pos.z;
        yaw = heading + receiving * drift * 0.05;
        xLocal = rx * c - rz * s;
        zLocal = rx * s + rz * c;
      }
      const width = 1.94 + 3.62 * Math.abs(Math.sin(yaw - ship.headingRad));
      // An end-on cast sweeps the bow round to the receiving side before the line takes the strain.
      const guard = age === undefined ? Math.max(guardAt(zLocal), ease(0, 0.125, progress)) : guardAt(zLocal);
      const clear = xLocal + receiving * guard * Math.max(0, beam + width - receiving * xLocal);
      const x = ship.pos.x + c * clear + s * zLocal,
        z = ship.pos.z - s * clear + c * zLocal;
      const eye = ctx.camera.globalPosition;
      const range = Math.hypot(eye.x - x, eye.y, eye.z - z);
      const close = range < 220;
      root.setEnabled(true);
      distant.setEnabled(!close);

      // Fit a five-point waterplane locally. Sample at the drawn position, including the haul.
      const bow = Math.sin(yaw),
        forward = Math.cos(yaw);
      const mid = height(x, z, t);
      let y = mid,
        pitch = 0,
        roll = 0;
      if (close) {
        const fore = height(x + bow * 2.44, z + forward * 2.44, t),
          aft = height(x - bow * 2.44, z - forward * 2.44, t);
        const port = height(x - forward, z + bow, t),
          starboard = height(x + forward, z - bow, t);
        y = (fore + aft + port + starboard + 4 * mid) / 8;
        const tilt = ctx.reducedMotion ? 0.6 : 1;
        pitch = tilt * clamp(Math.atan2(aft - fore, 4.88), -0.32, 0.32);
        roll = tilt * clamp(Math.atan2(starboard - port, 2), -0.41, 0.41);
      }
      root.position.set(x, y + 0.065 * ease(0.54, 0.98, progress), z);
      root.rotation.set(pitch, yaw, roll);
      lamp.update(ctx.lampLevel ?? 0, range);

      const wind = ctx.wind?.fromRad ?? 0;
      const pressure = ease(0, 7, ctx.wind?.speedMs ?? 4);
      cloth.flag.rotation.y = wind - yaw;
      cloth.flag.rotation.x = -(1 - pressure) * 0.63;
      cloth.flag.scaling.z = (0.8 + 0.2 * pressure) * (1 - 0.51 * haul);
      cloth.update(close ? idle : 0);

      const detail = model.detail(close);
      if (!detail) {
        if (range < 260) prepareWaiting();
        return;
      }
      const { hull, line, passengers, wreck } = detail;
      if (!close && !hull.isEnabled()) return;
      hull.setEnabled(close);
      const release = ctx.reducedMotion && age !== undefined ? 1 : ease(0, 0.85, age ?? 0);
      const tied = close && (recovery > 0 || age !== undefined) && release < 1;
      line.mesh.setEnabled(tied);
      if (tied || (close && !aboard && progress > 0)) {
        const player = shipRoot.computeWorldMatrix(true);
        const boat = root.computeWorldMatrix(true);
        if (tied)
          line.update(
            player,
            boat,
            size,
            receiving,
            age === undefined ? recovery : 1,
            release,
            range,
            !!ctx.reducedMotion,
          );
        boat.invertToRef(inverse);
        player.multiplyToRef(inverse, shipToBoat);
      }
      passengers.update(
        close && !aboard,
        size,
        receiving,
        progress,
        shipToBoat,
        Math.atan2(ship.pos.x - x, ship.pos.z - z) - yaw,
        idle,
        !!ctx.reducedMotion,
        shipRoot,
      );
      for (let i = 0; i < wreck.length; i++) {
        const piece = wreck[i]!;
        const [u, v] = wreckOffsets[i]!;
        const px = site.x + u,
          pz = site.z + v;
        const covered = Math.abs(across + u * c - v * s) < beam + 1.3 && Math.abs(along + u * s + v * c) < end + 1.3;
        const visible = range < 148 && !covered && Math.hypot(x - px, z - pz) > 4.8;
        piece.setEnabled(visible);
        if (visible) {
          const water = waves.sample(px, pz, t);
          piece.position.set(px, water.height, pz);
          piece.rotation.set(
            water.normal.z * 0.6,
            i * 2.14 + idle * 0.027,
            (i === 0 ? 0.34 : 0) - water.normal.x * 0.6,
          );
        }
      }
    },
    dispose() {
      deck?.dispose();
      deck = undefined;
      model?.dispose();
      model = undefined;
      reset();
    },
  };
}
