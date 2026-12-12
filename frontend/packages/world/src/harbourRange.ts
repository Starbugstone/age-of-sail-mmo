import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { SubMesh } from '@babylonjs/core/Meshes/subMesh';
import type { Scene } from '@babylonjs/core/scene';
import { discardOutsideBand } from './distance';

/** The same paint is shared by all tiers and ports. Bind coverage on each draw,
 * including consecutive draws which reuse the material. */
export class HarbourRange extends MaterialPluginBase {
  private readonly bands = new WeakMap<AbstractMesh, { low: number; high: number }>();
  constructor(mat: StandardMaterial) {
    super(mat, 'Harbour range', 307, { AOS_PORT_RANGE: true }, true, false);
    this.registerForExtraEvents = true;
    this._enable(true);
  }
  show(mesh: AbstractMesh, low: number, high: number) {
    mesh.setEnabled(high > low);
    if (high <= low) return;
    const band = this.bands.get(mesh);
    if (band) {
      band.low = low;
      band.high = high;
    } else this.bands.set(mesh, { low, high });
  }
  override getUniforms() {
    return { ubo: [{ name: 'rangeMask', size: 2, type: 'vec2' }], fragment: 'uniform vec2 rangeMask;' };
  }
  override hardBindForSubMesh(buffer: UniformBuffer, _scene: Scene, _engine: AbstractEngine, sub: SubMesh) {
    const band = this.bands.get(sub.getMesh())!;
    buffer.updateFloat2('rangeMask', band.low, band.high);
  }
  override getCustomCode(stage: string) {
    return stage === 'fragment' ? { CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: discardOutsideBand } : null;
  }
}
