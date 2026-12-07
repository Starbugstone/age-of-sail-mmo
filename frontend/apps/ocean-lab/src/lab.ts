/**
 * Composition root of the ocean laboratory. Wires the packages through their contracts:
 *   environment + ocean (@aos/ocean) · world (@aos/world) · ship visual (@aos/ships)
 *   horizontal motion (@aos/sailing-model) · HUD (@aos/ui via LabHud.vue)
 * The future game app reuses the same packages and swaps LocalShipSimulator for a
 * follower of server-approved path segments (ShipMotionSource).
 */
import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import {
  clamp,
  type EnvironmentState,
  type FrameContext,
  type QualityPreset,
  type ShipMotionState,
  type Vec2,
} from '@aos/contracts';
import { createBuoyancy, createEnvironment, createOcean } from '@aos/ocean';
import { HULLS, LocalShipSimulator, apparentWind, windHeel } from '@aos/sailing-model';
import { loadShip } from '@aos/ships';
import { createWorld } from '@aos/world';
import { steerToWaypoint } from './autopilot';
import { CameraRig } from './cameraRig';
import { FrameStats } from './frameStats';
import { HelmKeyboard } from './input';
import type { LabState } from './state';

const HULL_ID = 'hero-merchant';
const REGION_ID = 'lab-region';

export interface LabHandle {
  setEnvironment(patch: Partial<EnvironmentState>): void;
  setQuality(q: QualityPreset): void;
  setWaypoint(p: Vec2 | null): void;
  setLoad(fraction: number): void;
  setReducedMotion(on: boolean): void;
  setZoom(zoom: number): void;
  resetShip(): void;
  dispose(): void;
}

export async function startLab(canvas: HTMLCanvasElement, state: LabState): Promise<LabHandle> {
  const engine = new Engine(
    canvas,
    true,
    { stencil: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' },
    false,
  );
  if (engine.webGLVersion < 2) throw new Error('WebGL 2 is required for the ocean laboratory.');
  const scene = new Scene(engine);
  const assetBaseUrl = `${import.meta.env.BASE_URL}assets/`;

  const rig = new CameraRig(scene, canvas);
  scene.activeCamera = rig.camera;

  const environment = createEnvironment(scene, { initial: state.environment });
  const ocean = createOcean(scene, { environment });
  const world = await createWorld(scene, { regionId: REGION_ID, quality: state.quality, assetBaseUrl });
  ocean.setShore(world.shore);
  const ship = await loadShip(scene, { id: HULL_ID, quality: state.quality, assetBaseUrl });
  const buoyancy = createBuoyancy(ship.spec, ocean.sampler);
  const hull = HULLS[HULL_ID];
  if (!hull) throw new Error(`Unknown hull ${HULL_ID}`);

  const spawnState = (): ShipMotionState => ({
    pos: world.spawn.pos,
    headingRad: world.spawn.headingRad,
    speedMs: 0,
    yawRateRadS: 0,
    sails: 'reefed',
    sailFill: 0,
    grounded: false,
  });
  const sim = new LocalShipSimulator(spawnState());
  let waypoint: Vec2 | null = null;

  const unregisterWake = ocean.addWakeSource({
    position: () => sim.current().pos,
    headingRad: () => sim.current().headingRad,
    speedMs: () => sim.current().speedMs,
    lengthM: ship.spec.lengthM,
    beamM: ship.spec.beamM,
  });

  const helm = new HelmKeyboard(window, (action) => {
    if (action === 'chart') state.ui.chartOpen = !state.ui.chartOpen;
    if (action === 'diagnostics') state.ui.diagnosticsOpen = !state.ui.diagnosticsOpen;
    if (action === 'reset') handle.resetShip();
    if (action === 'clearWaypoint') handle.setWaypoint(null);
  });

  const stats = new FrameStats();
  let timeSec = 0;
  let hudTimer = 0;
  let lastFrame = performance.now();

  const applyQuality = (q: QualityPreset): void => {
    const dpr = window.devicePixelRatio || 1;
    engine.setHardwareScalingLevel(q === 'low' ? 1.5 : q === 'medium' ? 1 : 1 / Math.min(dpr, 2));
    for (const s of [environment, ocean, world, ship]) s.setQuality(q);
  };
  applyQuality(state.quality);

  engine.runRenderLoop(() => {
    const now = performance.now();
    stats.push(now - lastFrame);
    lastFrame = now;
    const dtSec = clamp(engine.getDeltaTime() / 1000, 0, 0.1);
    timeSec += dtSec;
    const env = environment.environment;

    let rudder = helm.rudder();
    let autopilotInfo: LabState['ship']['autopilot'] = null;
    const before = sim.authoritative();
    if (waypoint) {
      const cmd = steerToWaypoint(before.pos, before.headingRad, before.yawRateRadS, waypoint, env.wind);
      if (cmd.arrived) waypoint = null;
      else if (!helm.manualSteering) rudder = cmd.rudder;
      autopilotInfo = { distanceM: cmd.distanceM, mustTack: cmd.mustTack };
    }

    sim.advance(
      dtSec,
      { rudder, sails: helm.sails },
      { hull, wind: env.wind, loadFraction: state.loadFraction, world: world.query },
    );
    const motion = sim.current();
    const apparent = apparentWind(env.wind, motion.headingRad, motion.speedMs);
    const pose = buoyancy.step(dtSec, timeSec, {
      pos: motion.pos,
      headingRad: motion.headingRad,
      speedMs: motion.speedMs,
      windHeelRad: windHeel(apparent, motion.sailFill),
      loadFraction: state.loadFraction,
    });
    ship.applyPose(pose);
    rig.update(dtSec, motion.pos.x, motion.pos.z, motion.headingRad, pose.heaveM);

    const ctx: FrameContext = { dtSec, timeSec, camera: rig.camera, focus: rig.focus };
    ship.updateRig(ctx, {
      apparentWindRelRad: apparent.relRad,
      apparentWindSpeedMs: apparent.speedMs,
      sails: motion.sails,
      sailFill: motion.sailFill,
      speedMs: motion.speedMs,
      lightsOn: environment.isDark,
    });
    environment.update(ctx);
    ocean.update(ctx);
    world.update(ctx);
    scene.render();

    hudTimer += dtSec;
    if (hudTimer > 0.1) {
      hudTimer = 0;
      state.ship.pos = motion.pos;
      state.ship.headingRad = motion.headingRad;
      state.ship.speedMs = motion.speedMs;
      state.ship.sails = motion.sails;
      state.ship.grounded = motion.grounded;
      state.ship.waypoint = waypoint;
      state.ship.autopilot = autopilotInfo;
      state.ship.elevationAhead = world.query.elevationAt(
        motion.pos.x + Math.sin(motion.headingRad) * 80,
        motion.pos.z + Math.cos(motion.headingRad) * 80,
      );
      state.stats = {
        ...stats.summary(),
        drawCalls: engine._drawCalls?.current ?? 0,
        meshes: scene.getActiveMeshes().length,
      };
      state.tick++;
    }
  });

  const onResize = (): void => engine.resize();
  window.addEventListener('resize', onResize);

  const handle: LabHandle = {
    setEnvironment(patch) {
      const next = { ...environment.environment, ...patch };
      environment.setEnvironment(next);
      ocean.setEnvironment(next);
      state.environment = next;
    },
    setQuality(q) {
      state.quality = q;
      applyQuality(q);
    },
    setWaypoint(p) {
      waypoint = p;
      state.ship.waypoint = p;
    },
    setLoad(f) {
      state.loadFraction = clamp(f, 0, 1);
    },
    setReducedMotion(on) {
      state.reducedMotion = on;
      rig.reducedMotion = on;
    },
    setZoom(z) {
      rig.zoom = clamp(z, 0, 1);
    },
    resetShip() {
      sim.reset(spawnState());
      buoyancy.reset();
      waypoint = null;
    },
    dispose() {
      unregisterWake();
      window.removeEventListener('resize', onResize);
      for (const s of [ship, world, ocean, environment]) s.dispose();
      engine.dispose();
    },
  };
  rig.reducedMotion = state.reducedMotion;
  state.chart = world.chart;
  state.ready = true;
  return handle;
}
