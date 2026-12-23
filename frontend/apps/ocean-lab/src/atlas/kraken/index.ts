import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { AssetContainer } from '@babylonjs/core/assetContainer';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import type { KrakenImpact } from '@aos/audio';
import type { LabSystem, QualityPreset, Vec2, WaveSampler } from '@aos/contracts';
import { modelUrl } from '../../modelAssets';
import { choreography, cycleTime, CYCLE_SEC, IMPACT_SEC, PLUNGE_SEC, lair, fromRig } from './choreography';
import type { Battle } from './battle';
import type { HullPull } from './grip';
import { createWash } from './wash';
import type { SurfacePulses } from '@aos/ocean';
import { displace } from './surge';
import { createRunoff } from './runoff';
import { actionPlayer, hasSlap, wristTime, type Stage } from './action';
import { createRecovery } from './recovery';
import { createPoise, founder, topple, TOPPLE_SEC } from './poise';
import { WetHide, wetLine } from './skin';
import { createReach, footing, landing, letGoAt, type Deck } from './reach';
import { BRIG, hullGap } from './hull';

interface Options {
  assetBaseUrl: string;
  sampler: WaveSampler;
  preloaded?: AssetContainer;
  quality: QualityPreset;
  origin: Vec2;
  start: { pos: Vec2; headingRad: number };
  onImpact?: (kind: KrakenImpact, pace?: number, strength?: number) => void;
  pulses?: SurfacePulses;
  battle?: Pick<Battle, 'staging'>;
  /** The ship as last drawn, for an arm laid over her moving rail. */
  deck?: () => Deck | undefined;
  sun?: () => { x: number; y: number; z: number };
}

export interface KrakenInspection extends ReturnType<typeof choreography> {
  x: number;
  z: number;
  /** Approximate clearance at the raised striking arm and the top of the mantle. */
  strikerM: number;
  mantleM: number;
  /** Clearance over the water between the striking arm and the ship's side. */
  hullM: number;
  foamSites: number;
  visible: boolean;
  bones: number;
  triangles: number;
}

export interface Kraken extends LabSystem {
  inspect(): KrakenInspection;
  displace(t: number, reduced: boolean, pull?: HullPull): void;
}

/** The rig follows either the isolated viewer clock or a fixed-step battle. */
export async function createKraken(scene: Scene, options: Options): Promise<Kraken> {
  const opening = lair(options.start);
  let anchor = opening;
  const asset =
    options.preloaded ?? (await LoadAssetContainerAsync(modelUrl(options.assetBaseUrl + 'kraken/kraken.glb'), scene));
  const take = asset.animationGroups[0];
  const skeleton = asset.skeletons[0];
  if (scene.isDisposed || !take || !skeleton || !asset.meshes[0]) {
    asset.dispose();
    throw new Error('Cannot open Kraken animation');
  }
  asset.addAllToScene();
  // The lair stays at the committed breach. The body leans and lunges from it.
  const lairNode = new TransformNode('Kraken', scene);
  const root = new TransformNode('Kraken body', scene);
  root.parent = lairNode;
  asset.meshes[0].parent = root;
  // Sample all emission positions in rig space, before orienting the live model.
  for (const mesh of asset.meshes) {
    mesh.isPickable = false;
    if (mesh.skeleton) {
      // The arms point straight up at bind time. Keep a single envelope
      // for all poses so a swipe stays visible with the head off camera.
      mesh.setBoundingInfo(new BoundingInfo(new Vector3(-37, -57, -40), new Vector3(37, 36, 40)));
    }
  }
  const hides = asset.materials
    .filter((m): m is PBRMaterial => m instanceof PBRMaterial && m.name !== 'Amber')
    .map((m) => new WetHide(m));
  take.start(true);
  take.pause();
  // Sample the slap against the loaded armature once. The burst itself
  // stays anchored on the surface as the wrist recoils.
  const seek = (t: number) => take.goToFrame(take.from + ((take.to - take.from) * t) / CYCLE_SEC);
  const joint = (name: string) => skeleton.bones.find((b) => b.name === name)!.getTransformNode()!;
  const tip = joint('Hunter.L.21');
  const mantle = joint('Mantle');
  const hood = joint('HoodTip');
  const scout = joint('Hunter.R.21');
  const hook = joint('Guard.R.16');
  const act = options.battle ? actionPlayer(skeleton, seek) : undefined;
  const poise = act ? createPoise(skeleton, seek) : undefined;
  const reach = act ? createReach(skeleton, root, seek) : undefined;
  /** Everything about a pose follows from the stage, so a seek repeats it. */
  function stand(stage: Stage) {
    const { x, z, yaw } = footing(stage);
    const c = Math.cos(stage.anchor.bearing),
      s = Math.sin(stage.anchor.bearing);
    root.position.x = x * c - z * s;
    root.position.z = x * s + z * c;
    root.rotation.y = yaw;
    act!(stage);
    poise!(stage);
    reach!(stage, options.origin, options.deck?.());
  }
  const recover = act ? createRecovery(skeleton, lairNode, stand) : undefined;
  const striker = skeleton.bones.filter((b) => b.name.startsWith('Hunter.L.')).map((b) => b.getTransformNode()!);
  const casting = ['L', 'R'].flatMap((side) =>
    ['02', '08', '14', '21'].map((id) => joint('Hunter.' + side + '.' + id)),
  );
  const runoff = createRunoff(scene, skeleton, seek, !!act);
  const wakeOrigin = (t: number) => {
    seek(t);
    return mantle.computeWorldMatrix(true).getTranslation().subtractInPlace(root.position);
  };
  const rise = wakeOrigin(2.82);
  const plunge = wakeOrigin(PLUNGE_SEC);
  const wash = createWash(scene, options.sampler, lairNode, skeleton, seek, runoff.verticalSpeed, !!act);
  const centres = { rise, plunge, hit: wash.impact };
  function rotated(bearing: number) {
    const frame = { x: 0, z: 0, bearing };
    return {
      rise: fromRig(frame, centres.rise),
      hit: fromRig(frame, centres.hit),
      plunge: fromRig(frame, centres.plunge),
    };
  }
  let local = rotated(anchor.bearing);
  lairNode.rotation.y = anchor.bearing;
  let previousDive: { x: number; z: number } | undefined;
  const triangles = asset.meshes.reduce((sum, m) => sum + m.getTotalIndices() / 3, 0);
  seek(0);
  let second = 0;
  let timeSec = 0;
  let surfaced = false;
  let pull: HullPull;
  function clearance(node: TransformNode) {
    node.computeWorldMatrix(true);
    const p = node.getAbsolutePosition();
    return p.y - options.sampler.sample(p.x, p.z, timeSec).height;
  }
  function gap() {
    const ship = options.battle?.staging().aim.ship;
    if (!ship) return Infinity;
    striker.at(-1)!.computeWorldMatrix(true);
    let least = Infinity;
    for (const node of striker.slice(8)) {
      const p = node.getAbsolutePosition();
      const at = { x: p.x + options.origin.x, z: p.z + options.origin.z };
      if (p.y > -1.5) least = Math.min(least, Math.hypot(hullGap(ship, at, BRIG), Math.max(0, p.y - 5.5)));
    }
    return least;
  }
  let quality = options.quality;
  return {
    displace(t, reduced, load) {
      pull = reduced ? undefined : load;
      const stage = options.battle?.staging();
      if (stage && stage.anchor !== anchor) {
        anchor = stage.anchor;
        lairNode.rotation.y = anchor.bearing;
        local = rotated(anchor.bearing);
        previousDive = stage.previous
          ? fromRig({ ...stage.previous, x: stage.previous.x - anchor.x, z: stage.previous.z - anchor.z }, plunge)
          : undefined;
      }
      if (!options.pulses) return;
      const leaving = stage?.exitFrom !== undefined && stage.exitFrom < PLUNGE_SEC - 3.7;
      displace(
        options.pulses,
        stage?.waterSec ?? cycleTime(t),
        anchor.x - options.origin.x,
        anchor.z - options.origin.z,
        // The slap breaks where the arm really came down.
        stage && hasSlap(stage) ? { ...local, hit: landing(stage) } : local,
        reduced,
        stage ? (previousDive ?? null) : t >= CYCLE_SEC ? local.plunge : null,
        hasSlap(stage),
        stage?.kind === 'dive' && !leaving ? stage.aim.surgeM : undefined,
        stage?.beaten === undefined
          ? undefined
          : { age: stage.beaten - TOPPLE_SEC, slot: stage.exitFrom! < 12 ? 1 : 0 },
      );
      // The breach wave has died out by the time the wrist can reach the
      // ship. Use its slot for the trough beside the loaded gunwale.
      if (pull) options.pulses.set(0, pull.x, pull.z, 1.7, -0.46 * pull.froth);
    },
    setQuality(q) {
      quality = q;
    },
    update(ctx) {
      timeSec = ctx.timeSec;
      const previous = second;
      const stage = options.battle?.staging();
      second = !ctx.reducedMotion && stage ? stage.second : cycleTime(timeSec, ctx.reducedMotion);
      const x = anchor.x - options.origin.x;
      const z = anchor.z - options.origin.z;
      const distance = Math.hypot(x - ctx.focus.x, z - ctx.focus.z);
      const visible = distance < (quality === 'low' ? 500 : 1000);
      lairNode.setEnabled(visible);
      if (!visible) {
        wash.mesh.setEnabled(false);
        runoff.mesh.setEnabled(false);
        return;
      }
      const water = options.sampler.sample(x, z, ctx.timeSec);
      const sink = ctx.reducedMotion && stage ? Math.max(0, 3.8 - stage.second, stage.second - 23) * 14 : 0;
      // A brief recoil runs from the waterline up the mantle on a clean hit.
      const jolt = ctx.reducedMotion ? 0 : (stage?.recoil ?? 0);
      const fall = stage && !ctx.reducedMotion ? topple(stage) : 0;
      root.rotation.x = -0.185 * jolt - 0.16 * fall;
      root.rotation.z = 0.98 * fall;
      lairNode.position.set(x, water.height * 0.55, z);
      root.position.y = -sink - 1.6 * jolt - 2.2 * fall - (fall && founder(stage!));
      for (const hide of hides) {
        hide.sea = water.height;
        hide.line = wetLine(second);
      }
      const wake = stage && !ctx.reducedMotion ? recover?.(stage) : undefined;
      if (stage && !ctx.reducedMotion) stand(stage);
      else {
        root.position.x = root.position.z = root.rotation.y = 0;
        seek(second);
      }
      const slap = hasSlap(stage);
      const wrist = wristTime(stage, second);
      const rate = (wrist - wristTime(stage, second - 1 / 60)) * 60;
      const release = stage && letGoAt(stage);
      wash.update(
        ctx,
        quality,
        second,
        slap,
        local.plunge,
        { second: wrist, rate, caught: release !== undefined },
        pull,
        wake,
        stage,
        options.origin,
      );
      runoff.update(lairNode, wrist, quality, !!ctx.reducedMotion, ctx.whiteLight!, stage, wake);
      mantle.computeWorldMatrix(true);
      const body = mantle.getAbsolutePosition();
      if (quality !== 'low' && options.sun && options.pulses) {
        const light = options.sun();
        for (let i = 0; i < casting.length; i++) options.pulses.cast(i, casting[i]!.getAbsolutePosition(), light);
      }
      options.pulses?.shade(body.x, body.z, 14, Math.max(0, Math.min(1, (body.y + 10) / 9)));
      // On a catch the striking arm has its own recovery. Sound the first
      // upward crossing of the actual wave, even if the hook dips again.
      if (second < previous && stage?.exitFrom === undefined) surfaced = false;
      const emerged =
        release !== undefined
          ? (stage?.exitFrom !== undefined || second >= release) && clearance(tip) >= 0
          : wrist >= 18.63;
      if (!ctx.reducedMotion && second > previous && second - previous < 0.5) {
        const level = Math.min(1, 62 / Math.max(1, distance));
        // The beak opens twice. Follow the pass clock, so even a faster
        // attack takes a breath and falls silent just before contact.
        if (stage?.exitFrom === undefined) {
          if (previous < 3.72 && second >= 3.72) options.onImpact?.('kraken-call', stage?.pace, level);
          if (slap && previous < 15.12 && second >= 15.12)
            options.onImpact?.(stage?.kind === 'grab' ? 'kraken-snarl' : 'kraken-screech', stage?.pace, level);
        }
        if (previous < 2.32 && second >= 2.32) options.onImpact?.('kraken-breach', stage?.pace, level);
        if (slap && previous < IMPACT_SEC && second >= IMPACT_SEC)
          options.onImpact?.('kraken-strike', stage?.pace, level);
        if (slap && !surfaced && emerged) options.onImpact?.('kraken-lift', stage?.pace, level);
        if (previous < PLUNGE_SEC && second >= PLUNGE_SEC) options.onImpact?.('kraken-dive', stage?.pace, level);
      }
      // The first tick of an exit jumps to the dive. Leave the splash for the
      // next one, or a hook that is already clear of the water stays silent.
      const cutting = stage?.exitFrom !== undefined && stage.exitAge < 0.1;
      surfaced ||= emerged && !(cutting && Math.abs(second - previous) > 0.1);
    },
    inspect() {
      const strikerM = clearance(tip);
      const mantleM = clearance(hood);
      return {
        ...choreography(second),
        x: anchor.x,
        z: anchor.z,
        strikerM,
        mantleM,
        foamSites: wash.mesh.isEnabled() ? wash.visibleSites() : 0,
        hullM: gap(),
        visible: lairNode.isEnabled() && Math.max(strikerM, mantleM, clearance(scout), clearance(hook)) > 0,
        bones: skeleton.bones.length,
        triangles,
      };
    },
    dispose() {
      options.pulses?.clear();
      wash.dispose();
      runoff.dispose();
      asset.dispose();
      root.dispose();
      lairNode.dispose();
    },
  };
}
