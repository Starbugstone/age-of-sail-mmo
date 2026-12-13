import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import type { FrameContext } from '@aos/contracts';
import type { Region } from './field';
import { discardOutsideBand, patchMorphGLSL } from './distance';

/** Selection only refills buffers on a cell change. The unsnapped eye and focus drive
 * continuous, reversible transitions between those uploads. */
export function sceneryRange(region: Region) {
  let x = 0,
    z = 0,
    eyeX = 0,
    eyeZ = 0;
  class Range extends MaterialPluginBase {
    constructor(
      mat: StandardMaterial,
      private readonly ground: boolean,
    ) {
      super(mat, 'Coastal range', 300, ground ? { AOS_GROUND: true } : { AOS_SCATTER: true }, true, true);
    }
    override getAttributes(attributes: string[]) {
      attributes.push('sceneryRange');
      if (this.ground) attributes.push('parentX', 'parentZ');
    }
    override getUniforms() {
      return {
        ubo: [
          { name: 'landFocus', size: 4, type: 'vec4' },
          { name: 'landEye', size: 4, type: 'vec4' },
        ],
        vertex: 'uniform vec4 landFocus, landEye;',
      };
    }
    override bindForSubMesh(buffer: UniformBuffer) {
      buffer.updateFloat4('landFocus', x, z, region.chunkSize, region.chunkSize * 7.9);
      buffer.updateFloat4('landEye', eyeX, eyeZ, region.bounds.minX, region.bounds.minZ);
    }
    override getCustomCode(stage: string): Record<string, string> {
      if (stage === 'fragment' && this.ground)
        return {
          CUSTOM_FRAGMENT_DEFINITIONS: 'varying float distanceMist;',
          CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
          #ifdef FOG
          color.rgb=mix(color.rgb,vFogColor,distanceMist);
          #endif`,
        };
      if (stage === 'fragment')
        return {
          CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec2 rangeMask;',
          CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: discardOutsideBand,
        };
      const defs = `attribute vec4 sceneryRange;\nvarying vec2 rangeMask; ${patchMorphGLSL}`;
      if (this.ground)
        return {
          CUSTOM_VERTEX_DEFINITIONS:
            'attribute vec4 sceneryRange;\nvarying float distanceMist;\n' +
            patchMorphGLSL +
            '\nattribute vec4 parentX;\nattribute vec4 parentZ;',
          CUSTOM_VERTEX_MAIN_END: `
          float farM=landFocus.w;
          distanceMist=.82*smoothstep(.35*farM,farM,distance(worldPos.xz,landFocus.xy));`,
        };
      return {
        CUSTOM_VERTEX_DEFINITIONS: defs,
        CUSTOM_VERTEX_UPDATE_WORLDPOS: `
          vec2 root=finalWorld[3].xz;
          vec2 origin=landEye.zw+floor((root-landEye.zw)/landFocus.z)*landFocus.z;
          float d=distance(root,landEye.xy);
          float split=abs(sceneryRange.z);
          float endM=sceneryRange.w;
          float blend=split>0.?smoothstep(.7*split,split,d):1.;
          // On the skyline a half-retired crown used to become a patch of
          // black stipple. Let a distant stand recede into its own roots.
          float retire=smoothstep(.73*endM,endM,d);
          worldPos.xyz=mix(worldPos.xyz,finalWorld[3].xyz,retire);
          worldPos.y+=patchMorph(origin,sceneryRange.x)*sceneryRange.y;
          rangeMask=sceneryRange.z>0.?vec2(blend,1.):vec2(0.,blend);`,
      };
    }
  }
  return {
    attach: (mat: StandardMaterial, terrain = false) => new Range(mat, terrain),
    update(ctx: FrameContext) {
      x = ctx.focus.x;
      z = ctx.focus.z;
      eyeX = ctx.camera.position.x;
      eyeZ = ctx.camera.position.z;
    },
  };
}
