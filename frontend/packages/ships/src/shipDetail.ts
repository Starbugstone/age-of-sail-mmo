import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type QualityPreset } from '@aos/contracts';

// Each level owns a half-open interval of the same stable screen-space pattern.
// Sharing the exact boundary keeps overlapping hulls opaque in either draw order.
const bands = new WeakMap<TransformNode, DetailBand>();

export function shipLodCoverage(mesh: AbstractMesh): number {
  const band = bands.get(mesh);
  return band ? band.end - band.start : Number(mesh.isEnabled(false));
}

class DetailBand {
  start = 0;
  end = 0;
  soften = 0;
  private readonly meshes = new Set<AbstractMesh>();

  add(mesh: AbstractMesh) {
    bands.set(mesh, this);
    this.meshes.add(mesh);
    mesh.setEnabled(this.visible);
    mesh.onDisposeObservable.addOnce(() => this.meshes.delete(mesh));
  }

  get visible() {
    return this.start < this.end;
  }

  set(start: number, end: number, soften = 0) {
    const wasVisible = this.visible;
    this.start = start;
    this.end = end;
    this.soften = soften;
    if (this.visible !== wasVisible) for (const mesh of this.meshes) mesh.setEnabled(this.visible);
  }
}

class DetailMaterial extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'Ship detail', 182, {});
    // Adjacent levels share materials. Bind the mask even on consecutive draws of the same effect.
    this.registerForExtraEvents = true;
    this._enable(true);
  }

  override getClassName() {
    return 'ShipDetailMaterial';
  }

  override getUniforms() {
    return {
      ubo: [{ name: 'shipCoverage', size: 3, type: 'vec3' }],
      vertex: 'uniform vec3 shipCoverage;',
      fragment: 'uniform vec3 shipCoverage;',
    };
  }

  override hardBindForSubMesh(buffer: UniformBuffer, _scene: Scene, _engine: AbstractEngine, subMesh: SubMesh) {
    const band = bands.get(subMesh.getMesh());
    buffer.updateFloat3('shipCoverage', band?.start ?? 0, band?.end ?? 1, band?.soften ?? 0);
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_MAIN_END: `
#if !defined(PBR_VERTEX_SHADER) && defined(VERTEXCOLOR) && defined(NORMAL)
  // The fittings share an eight-metre beam before scaling. The outboard
  // ones blend into the darker sides, the others into the sunlit deck.
  if (shipCoverage.z > 0.) {
    float cover = smoothstep(0.,.62,shipCoverage.z);
    float side = step(3.,abs(position.x));
    vec3 timber = mix(vec3(.55,.41,.275), vec3(.25,.19,.14), side);
    vColor.rgb = mix(vColor.rgb, timber, cover);
    vNormalW = normalize(vNormalW + vec3(0.,.95,0.)*cover*(1.-side));
  }
#endif`,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: '#define SHIP_DETAIL',
      CUSTOM_FRAGMENT_MAIN_BEGIN: `
        if (shipCoverage.x > 0. || shipCoverage.y < 1.) {
          float rank = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
          if (rank < shipCoverage.x || rank >= shipCoverage.y) discard;
        }`,
    };
  }
}

/** Outfits can be replaced while zoomed out. Join the new meshes at the current coverage. */
export function attachOrnaments(root: TransformNode, material: Material, meshes: AbstractMesh[]) {
  const band = bands.get(root);
  if (!band) return;
  new DetailMaterial(material);
  for (const mesh of meshes) band.add(mesh);
}

function transition(distance: number, start: number, width: number) {
  const t = clamp((distance - start) / width, 0, 1);
  return t * t * (3 - 2 * t);
}

// Keep the default chase view (~74 m, with a little movement in swell) on one complete model.
const playerRanges = {
  low: { near: 0, far: 100 },
  medium: { near: 82, far: 175 },
  high: { near: 95, far: 240 },
};
const highTraffic = { near: 68, far: 175 };
const duel = { near: 185, far: 560 };
const duelLow = { near: 0, far: 390 };

export function createShipDetail(root: TransformNode, traffic: boolean) {
  const levels = [new DetailBand(), new DetailBand(), new DetailBand()] as const;
  const ornaments = new DetailBand();
  bands.set(root, ornaments);
  return {
    levels,
    update(distance: number, quality: QualityPreset, hasClose: boolean, duelParticipant = false) {
      const { near, far } = duelParticipant
        ? quality === 'low'
          ? duelLow
          : duel
        : traffic
          ? quality === 'high'
            ? highTraffic
            : playerRanges.low
          : playerRanges[quality];
      // Preserve the single-level traffic budget. The main ship keeps fine rigging
      // until the old cutoff and eases it away as its projected size shrinks.
      const middle =
        !hasClose || !near ? 1 : traffic ? Number(distance >= near) : transition(distance, near, near * 0.5);
      const distant = traffic ? Number(distance >= far) : transition(distance, far, far * 0.75);
      levels[0].set(middle, 1);
      const soften = 4 * distant * (1 - distant);
      levels[1].set(distant, middle, soften);
      levels[2].set(0, distant, soften);
      ornaments.set(distant, 1, distant);
      return far;
    },
    add(mesh: AbstractMesh, index: number) {
      levels[index]!.add(mesh);
      const material = mesh.material;
      if (!traffic && material && !material.pluginManager?.getPlugin('Ship detail')) new DetailMaterial(material);
    },
  };
}
