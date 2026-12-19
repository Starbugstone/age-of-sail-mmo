import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { LoadAssetContainerAsync } from '@babylonjs/core/Loading/sceneLoader';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import '@babylonjs/loaders/glTF/2.0/glTFLoader';
import type { LabSystem, QualityPreset, Vec2, WaveSampler } from '@aos/contracts';
import { choreography, cycleTime, CYCLE_SEC, lair } from './choreography';
import { createWash, IMPACT_SEC } from './wash';
import type { SurfacePulses } from '@aos/ocean';
import { displace } from './surge';
import { createRunoff } from './runoff';

interface Options {
  assetBaseUrl: string;
  sampler: WaveSampler;
  quality: QualityPreset;
  origin: Vec2;
  start: { pos: Vec2; headingRad: number };
  onImpact?: (kind: 'splash' | 'ram' | 'breach' | 'plunge') => void;
  pulses?: SurfacePulses;
}

export interface KrakenInspection extends ReturnType<typeof choreography> {
  x: number;
  z: number;
  /** Approximate clearance at the raised striking arm and the top of the mantle. */
  strikerM: number;
  mantleM: number;
  foamSites: number;
  visible: boolean;
  bones: number;
  triangles: number;
}

export interface Kraken extends LabSystem {
  inspect(): KrakenInspection;
  displace(t: number, reduced: boolean): void;
}

/** Visual demonstration only. Uses the simulation clock, never a separate animation timer. */
export async function createKraken(scene: Scene, options: Options): Promise<Kraken> {
  const anchor = lair(options.start);
  const asset = await LoadAssetContainerAsync(options.assetBaseUrl + 'kraken/kraken.glb', scene);
  const take = asset.animationGroups[0];
  const skeleton = asset.skeletons[0];
  if (scene.isDisposed || !take || !skeleton || !asset.meshes[0]) {
    asset.dispose();
    throw new Error('Cannot open Kraken animation');
  }
  asset.addAllToScene();
  const root = new TransformNode('Kraken', scene);
  asset.meshes[0].parent = root;
  root.rotation.y = anchor.bearing;
  for (const mesh of asset.meshes) {
    mesh.isPickable = false;
    if (mesh.skeleton) {
      // The arms point straight up at bind time. Keep a single envelope
      // for all poses so a swipe stays visible with the head off camera.
      mesh.setBoundingInfo(new BoundingInfo(new Vector3(-37, -57, -40), new Vector3(37, 36, 40)));
    }
  }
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
  const runoff = createRunoff(scene, skeleton, seek);
  const wakeOrigin = (t: number) => {
    seek(t);
    return mantle.computeWorldMatrix(true).getTranslation().subtractInPlace(root.position);
  };
  const rise = wakeOrigin(2.82);
  const plunge = wakeOrigin(24.25);
  seek(IMPACT_SEC);
  const wash = createWash(scene, options.sampler, root, skeleton);
  const centres = { rise, plunge, hit: wash.impact };
  const triangles = asset.meshes.reduce((sum, m) => sum + m.getTotalIndices() / 3, 0);
  seek(0);
  let second = 0;
  let timeSec = 0;
  function clearance(node: TransformNode) {
    node.computeWorldMatrix(true);
    const p = node.getAbsolutePosition();
    return p.y - options.sampler.sample(p.x, p.z, timeSec).height;
  }
  let quality = options.quality;
  return {
    displace(t, reduced) {
      if (options.pulses)
        displace(
          options.pulses,
          cycleTime(t),
          anchor.x - options.origin.x,
          anchor.z - options.origin.z,
          centres,
          reduced,
        );
    },
    setQuality(q) {
      quality = q;
    },
    update(ctx) {
      timeSec = ctx.timeSec;
      const previous = second;
      second = cycleTime(timeSec, ctx.reducedMotion);
      const x = anchor.x - options.origin.x;
      const z = anchor.z - options.origin.z;
      const visible = Math.hypot(x - ctx.focus.x, z - ctx.focus.z) < (quality === 'low' ? 500 : 1000);
      root.setEnabled(visible);
      if (!visible) {
        wash.mesh.setEnabled(false);
        runoff.mesh.setEnabled(false);
        return;
      }
      const water = options.sampler.sample(x, z, ctx.timeSec);
      root.position.set(x, water.height * 0.55, z);
      seek(second);
      wash.update(ctx, quality, second);
      runoff.update(root, second, quality, !!ctx.reducedMotion, ctx.lampLevel ?? 0);
      mantle.computeWorldMatrix(true);
      const body = mantle.getAbsolutePosition();
      options.pulses?.shade(body.x, body.z, 14, Math.max(0, Math.min(1, (body.y + 10) / 9)));
      if (!ctx.reducedMotion && second > previous && second - previous < 0.5) {
        if (previous < 2.32 && second >= 2.32) options.onImpact?.('breach');
        else if (previous < IMPACT_SEC && second >= IMPACT_SEC) options.onImpact?.('ram');
        else if (previous < 18.63 && second >= 18.63) options.onImpact?.('splash');
        else if (previous < 24.22 && second >= 24.22) options.onImpact?.('plunge');
      }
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
        visible: root.isEnabled() && Math.max(strikerM, mantleM, clearance(scout), clearance(hook)) > 0,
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
    },
  };
}
