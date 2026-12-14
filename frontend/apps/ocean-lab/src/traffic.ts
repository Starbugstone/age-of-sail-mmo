/**
 * Merchant NPC traffic for the lab: a few vessels sailing looped routes through deep water.
 * Uses the same sailing model and autopilot as the player, so traffic obeys wind and land.
 * The lab authority reads the simulated positions for raids. Online, a server would own this fleet.
 */
import type { Scene } from '@babylonjs/core/scene';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { msToKnots } from '@aos/contracts';
import type {
  FrameContext,
  SeaStateId,
  HullDefinition,
  QualityPreset,
  ShipMotionState,
  ShipPose,
  ShipVisual,
  Vec2,
  WindState,
  WorldQuery,
  WaveSampler,
  BuoyancySolver,
  OceanSystem,
} from '@aos/contracts';
import { merchantFleet, type MerchantReading, type TradeLabSave } from '@aos/trade-lab';
import { createBuoyancy } from '@aos/ocean';
import {
  HULLS,
  LocalShipSimulator,
  FIXED_STEP_SEC,
  currentDraft,
  resolveFleet,
  apparentWind,
  sailingWind,
  windHeel,
} from '@aos/sailing-model';
import { haulingOrder, turnHelm } from '@aos/ships';
import { loadLabShip } from './modelAssets';
import { bestUpwindAngle, TackPlanner } from './autopilot';
import { inspectShipVisual, type TrafficInspection } from './inspect';

export interface TrafficShipInfo {
  readonly heaveM: number;
  readonly draftM: number;
  readonly speedMs: number;
  readonly id: string;
  readonly pos: Vec2;
  readonly headingRad: number;
}

interface Vessel {
  readonly id: string;
  readonly hull: HullDefinition;
  readonly closeHauledAngleRad: number;
  planner: TackPlanner;
  readonly sim: LocalShipSimulator;
  motion: ShipMotionState;
  pose: ShipPose | undefined;
  readonly visual: ShipVisual;
  readonly buoyancy: BuoyancySolver;
  route: readonly Vec2[];
  pendingRoute: readonly Vec2[] | null;
  leg: number;
  tack: number;
  rudder: number;
  haulUntilSec: number;
  unregisterWake: () => void;
}

const VISIBLE_RANGE_M = 6000;
const MIN_DEPTH_M = 12;

/** Small deterministic PRNG so routes are the same on every load (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** True when the straight leg a → b stays in water deeper than MIN_DEPTH_M. */
export function clearLeg(world: WorldQuery, a: Vec2, b: Vec2): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(2, Math.ceil(len / 40));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (world.elevationAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > -MIN_DEPTH_M) return false;
  }
  return true;
}

/**
 * Builds a closed loop of `points` waypoints around `centre`, each leg clear of land.
 * Returns null when the region has no room for one (e.g. a tiny lagoon).
 */
export function planRoute(world: WorldQuery, centre: Vec2, rng: () => number, points = 4): Vec2[] | null {
  const b = world.bounds;
  for (let attempt = 0; attempt < 60; attempt++) {
    const radius = 900 + rng() * 2400;
    const start = rng() * Math.PI * 2;
    const ox = centre.x + (rng() - 0.5) * 2000;
    const oz = centre.z + (rng() - 0.5) * 2000;
    const route: Vec2[] = [];
    for (let i = 0; i < points; i++) {
      const a = start + (i / points) * Math.PI * 2 + (rng() - 0.5) * 0.5;
      const r = radius * (0.7 + rng() * 0.5);
      const p = {
        x: Math.min(b.maxX - 200, Math.max(b.minX + 200, ox + Math.sin(a) * r)),
        z: Math.min(b.maxZ - 200, Math.max(b.minZ + 200, oz + Math.cos(a) * r)),
      };
      route.push(p);
    }
    if (route.every((p, i) => clearLeg(world, p, route[(i + 1) % route.length]!))) return route;
  }
  return null;
}

function merchantRoutes(world: WorldQuery, centre: Vec2, seed: number) {
  const rng = seededRandom(seed);
  return merchantFleet.map(({ id, hull }) => {
    const route = planRoute(world, centre, rng);
    // Draw the starting leg even on rollover so each merchant gets the same loop as a fresh load.
    const start = route ? Math.floor(rng() * route.length) : 0;
    return { id, hull, route, start };
  });
}

/** Arrival can be short of the waypoint. Check the crossing from the ship's actual position. */
function nearestClearLeg(world: WorldQuery, pos: Vec2, route: readonly Vec2[]): number {
  let nearest = -1;
  let distance = Infinity;
  for (const [i, point] of route.entries()) {
    const d = Math.hypot(point.x - pos.x, point.z - pos.z);
    if (d < distance && clearLeg(world, pos, point)) {
      nearest = i;
      distance = d;
    }
  }
  return nearest;
}

export interface TrafficOptions {
  readonly loadFraction?: number;
  readonly world: WorldQuery;
  readonly ocean: Pick<OceanSystem, 'addWakeSource'>;
  readonly sampler: WaveSampler;
  readonly centre: Vec2;
  readonly quality: QualityPreset;
  readonly assetBaseUrl: string;
  readonly seed?: number;
}

export class TrafficFleet {
  private readonly vessels: Vessel[] = [];

  private constructor(
    private readonly world: WorldQuery,
    private readonly loadFraction: number,
    private readonly centre: Vec2,
    private routeSeed: number,
  ) {}

  static async create(scene: Scene, opts: TrafficOptions): Promise<TrafficFleet> {
    const fleet = new TrafficFleet(opts.world, opts.loadFraction ?? 0.6, opts.centre, opts.seed ?? 1805);
    const fallback = HULLS['hero-merchant'];
    if (!fallback) return fleet;
    const upwindAngles = new Map<HullDefinition, number>();
    for (const { id: instanceId, hull: id, route, start } of merchantRoutes(opts.world, opts.centre, fleet.routeSeed)) {
      if (!route) continue;
      const hull = HULLS[id] ?? fallback;
      const closeHauledAngleRad = upwindAngles.get(hull) ?? bestUpwindAngle(hull);
      upwindAngles.set(hull, closeHauledAngleRad);
      const visual = await loadLabShip(scene, {
        id,
        instanceId,
        quality: opts.quality,
        traffic: true,
        assetBaseUrl: opts.assetBaseUrl,
      });
      const leg = (start + 1) % route.length;
      const from = route[start]!;
      const to = route[leg]!;
      const sim = new LocalShipSimulator({
        pos: from,
        headingRad: Math.atan2(to.x - from.x, to.z - from.z),
        speedMs: hull.maxSpeedMs * 0.6,
        yawRateRadS: 0,
        sails: 'full',
        sailFill: 1,
        grounded: false,
      });
      const vessel: Vessel = {
        id: instanceId,
        hull,
        closeHauledAngleRad,
        planner: new TackPlanner(closeHauledAngleRad),
        sim,
        motion: sim.authoritative(),
        pose: undefined,
        visual,
        buoyancy: createBuoyancy(visual.spec, opts.sampler, hull, opts.world),
        route,
        pendingRoute: null,
        tack: 0,
        rudder: 0,
        haulUntilSec: -Infinity,
        leg,
        unregisterWake: () => {},
      };
      vessel.unregisterWake = opts.ocean.addWakeSource({
        get pose() {
          return vessel.pose;
        },
        position: () => vessel.motion.pos,
        headingRad: () => vessel.motion.headingRad,
        speedMs: () => vessel.motion.speedMs,
        lengthM: visual.spec.lengthM,
        beamM: visual.spec.beamM,
      });
      fleet.vessels.push(vessel);
    }
    return fleet;
  }

  /** Queue only the latest daily routes. Keep all ships, interactions and current legs intact. */
  setRouteSeed(seed: number): void {
    if (seed === this.routeSeed) return;
    this.routeSeed = seed;
    for (const { id, route } of merchantRoutes(this.world, this.centre, seed)) {
      const vessel = this.vessels.find((v) => v.id === id);
      if (vessel) vessel.pendingRoute = route;
    }
  }

  step(
    player: LocalShipSimulator,
    hull: HullDefinition,
    load: number,
    wind: WindState,
    seaState: SeaStateId,
    tickTime: number,
  ): string[] {
    for (const v of this.vessels) {
      const s = v.sim.authoritative();
      const target = v.route[v.leg]!;
      const cond = { hull: v.hull, wind, seaState, loadFraction: this.loadFraction, world: this.world };
      const cmd = v.planner.steer(s, target, cond, tickTime);
      if (cmd.arrived || cmd.unreachable || s.grounded) {
        const join = cmd.arrived && v.pendingRoute ? nearestClearLeg(this.world, s.pos, v.pendingRoute) : -1;
        if (v.pendingRoute && join >= 0) {
          v.route = v.pendingRoute;
          v.pendingRoute = null;
          v.leg = join;
        } else {
          v.leg = (v.leg + 1) % v.route.length;
        }
        v.planner = new TackPlanner(v.closeHauledAngleRad);
      }
      if (haulingOrder(s.sails, 'full', v.tack, cmd.tack)) v.haulUntilSec = tickTime + 4;
      v.tack = cmd.tack;
      v.rudder = turnHelm(v.rudder, cmd.rudder, FIXED_STEP_SEC);
      v.sim.advance(FIXED_STEP_SEC, { rudder: cmd.rudder, sails: 'full', rowing: cmd.rowing }, cond);
    }
    const bodies = [
      { id: 'player', hull, state: player.authoritative(), draft: currentDraft(hull, load) },
      ...this.vessels.map((v) => ({
        id: v.id,
        hull: v.hull,
        state: v.sim.authoritative(),
        draft: currentDraft(v.hull, this.loadFraction),
      })),
    ];
    const result = resolveFleet(bodies, this.world);
    for (const body of result.bodies) {
      if (!result.contacts.has(body.id)) continue;
      const sim = body.id === 'player' ? player : this.vessels.find((v) => v.id === body.id)!.sim;
      sim.applyContact(body.state);
    }
    return [...(result.contacts.get('player') ?? [])];
  }

  merchants(): MerchantReading[] {
    return this.vessels.map((v) => ({ id: v.id, pos: v.sim.authoritative().pos }));
  }

  position(id: string): Vec2 | null {
    return this.vessels.find((v) => v.id === id)?.sim.authoritative().pos ?? null;
  }

  /** Merchants advance in whole ticks. Share the player clock's remainder with wake history and rendering. */
  sampleMotion(alpha: number): void {
    for (const v of this.vessels) {
      v.motion = v.sim.current(alpha);
      // Only a hull drawn for this sample can supply its waterline attitude.
      v.pose = undefined;
    }
  }

  update(
    ctx: FrameContext,
    wind: WindState,
    lightsOn: boolean,
    raidedUntil: TradeLabSave['raidedUntil'],
    now: number,
  ): void {
    for (const v of this.vessels) {
      const m = v.motion;
      const visible = Math.hypot(m.pos.x - ctx.focus.x, m.pos.z - ctx.focus.z) < VISIBLE_RANGE_M;
      v.visual.root.setEnabled(visible);
      if (!visible) continue;
      const apparent = apparentWind(sailingWind(wind), m.headingRad, m.speedMs);
      v.pose = v.buoyancy.step(ctx.dtSec, ctx.timeSec, {
        pos: m.pos,
        headingRad: m.headingRad,
        speedMs: m.speedMs,
        yawRateRadS: m.yawRateRadS,
        windHeelRad: windHeel(apparent, m.sailFill),
        loadFraction: this.loadFraction,
        grounded: m.grounded,
        squatM: m.squatM,
      });
      v.visual.applyPose(v.pose);
      v.visual.updateRig(ctx, {
        damageFraction: (raidedUntil[v.id] ?? now) > now ? 0.45 : 0,
        rudder: v.rudder,
        haulUntilSec: v.haulUntilSec,
        reducedMotion: ctx.reducedMotion,
        apparentWindRelRad: apparent.relRad,
        apparentWindSpeedMs: apparent.speedMs,
        flagWind: apparentWind(wind, m.headingRad, m.speedMs),
        sails: m.sails,
        sailFill: m.sailFill,
        speedMs: m.speedMs,
        lightsOn,
      });
    }
  }

  info(): TrafficShipInfo[] {
    return this.vessels.map((v) => {
      const m = v.motion;
      return {
        id: v.id,
        pos: m.pos,
        headingRad: m.headingRad,
        heaveM: v.visual.root.position.y,
        draftM: currentDraft(v.hull, this.loadFraction),
        speedMs: m.speedMs,
      };
    });
  }

  /** Read-only test inspection (control.inspect()). */
  inspect(): TrafficInspection[] {
    return this.vessels.map((v) => {
      const m = v.motion;
      return {
        id: v.id,
        x: m.pos.x,
        z: m.pos.z,
        speedKn: msToKnots(m.speedMs),
        grounded: m.grounded,
        elevationM: this.world.elevationAt(m.pos.x, m.pos.z),
        ...inspectShipVisual(v.visual),
      };
    });
  }

  vesselAtMesh(mesh: AbstractMesh): string | undefined {
    return this.vessels.find((v) => mesh.isDescendantOf(v.visual.root))?.id;
  }

  setQuality(q: QualityPreset): void {
    for (const v of this.vessels) {
      v.buoyancy.setQuality?.(q);
      v.visual.setQuality(q);
    }
  }

  dispose(): void {
    for (const v of this.vessels) {
      v.unregisterWake();
      v.visual.dispose();
    }
    this.vessels.length = 0;
  }
}
