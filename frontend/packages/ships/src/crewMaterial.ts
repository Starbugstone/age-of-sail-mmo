import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { SLOTS } from './crewCast';
import { JOINTS } from './figure';
import { bindSternLanterns, sternLanternGlsl, sternLanternUniforms, type SternLanterns } from './sternLanterns';

/** Texels across the crew texture: three for each joint, then one dye for each palette slot. */
export const CREW_TEXELS = 3 * JOINTS.length + SLOTS.length;

/** Use the ship's normal PBR light/fog path, including its mesh-scoped point lights. */
export class CrewMaterial extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private readonly stern?: SternLanterns,
  ) {
    super(material, 'Deck figures', 180, {}, true, true);
  }

  /** One row for each figure, the helm and each worked line. */
  figures: BaseTexture | null = null;
  /** Apparent wind along the ship's axes and the flutter clock. */
  readonly wind = { x: 0, z: 0, clock: 0 };

  override getUniforms() {
    return {
      ubo: [{ name: 'crewWind', size: 3, type: 'vec3' }, ...sternLanternUniforms.ubo],
      vertex: 'uniform vec3 crewWind;',
      fragment: sternLanternUniforms.fragment,
    };
  }
  override getSamplers(samplers: string[]): void {
    samplers.push('crewFigures');
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat3('crewWind', this.wind.x, this.wind.z, this.wind.clock);
    if (this.figures) buffer.setTexture('crewFigures', this.figures);
    bindSternLanterns(buffer, this.stern);
  }
  override getAttributes(attributes: string[]): void {
    attributes.push('crewSkin', 'crewDress');
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'fragment') {
      // Only a directional source sets below the sea. Lanterns and skylight retain their own values.
      const lights = Object.fromEntries(
        [0, 1, 2, 3].map((i) => [
          `CUSTOM_LIGHT${i}_COLOR`,
          `
        #ifdef DIRLIGHT${i}
          diffuse${i}.rgb *= smoothstep(-0.08, 0.04, -normalize(light${i}.vLightData.xyz).y);
        #endif
      `,
        ]),
      );
      return {
        ...lights,
        CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec4 vCrewDye; varying vec2 vCrewAir;' + sternLanternGlsl.definitions,
        CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
          // Woven stripes follow the cloth's own warp.
          float warp = smoothstep(.30, .42, abs(fract(vAlbedoUV.x * 78.) - .5));
          vec3 dyed = vCrewDye.rgb * mix(vec3(1.), vec3(.30, .38, .52), vCrewDye.a * warp);
          surfaceAlbedo *= 1.14 * dyed;
          // Shade between limbs and under brims goes to warm umber, as the hull's own glazes do.
          float air = vCrewAir.x;
          surfaceAlbedo *= mix(vec3(.44, .34, .29), vec3(1.), smoothstep(.0, .74, air));
          // Sunlit planks throw a little warmth up into anything that faces them.
          surfaceAlbedo *= 1. + vec3(.16, .10, .04) * max(0., -normalW.y) * vCrewAir.y;
          // The painter's rim: cloth and skin catch light at the turning edge.
          float edge = 1. - abs(dot(normalize(viewDirectionW), normalW));
          surfaceAlbedo *= 1. + vec3(.40, .32, .22) * edge * edge * edge * air * (.55 + .45 * normalW.y);
        `,
        CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: sternLanternGlsl.apply(),
      };
    }
    return {
      CUSTOM_VERTEX_DEFINITIONS: `
        attribute vec4 crewSkin;
        attribute vec4 crewDress;
        uniform highp sampler2D crewFigures;
        varying vec4 vCrewDye;
        varying vec2 vCrewAir;
        void crewJoint(int bone, int row, out vec4 x, out vec4 y, out vec4 z) {
          x = texelFetch(crewFigures, ivec2(3 * bone, row), 0);
          y = texelFetch(crewFigures, ivec2(3 * bone + 1, row), 0);
          z = texelFetch(crewFigures, ivec2(3 * bone + 2, row), 0);
        }
      `,
      CUSTOM_VERTEX_UPDATE_POSITION: `
        // Every byte arrives whole: two joints, the second's weight and how freely the cloth flies,
        // then the dye slot, the open air around the vertex and the wearer's row.
        int crewRow = int(crewDress.z + .5);
        if (crewSkin.x > 254.) {
          // A worked line: sweep a ring along the nodes laid by the hands.
          int ring = int(position.y + .5);
          vec4 here = texelFetch(crewFigures, ivec2(ring, crewRow), 0);
          vec3 back = texelFetch(crewFigures, ivec2(max(0, ring - 1), crewRow), 0).xyz;
          vec3 on = texelFetch(crewFigures, ivec2(min(15, ring + 1), crewRow), 0).xyz;
          vec3 run = normalize(on - back + vec3(0., 1e-5, 0.));
          vec3 across = normalize(cross(run, vec3(.28, .17, .94)));
          normalUpdated = across * cos(position.x) + cross(run, across) * sin(position.x);
          positionUpdated = here.xyz + normalUpdated * here.w;
        } else {
          vec4 ax, ay, az, bx, by, bz;
          crewJoint(int(crewSkin.x + .5), crewRow, ax, ay, az);
          crewJoint(int(crewSkin.y + .5), crewRow, bx, by, bz);
          float second = crewSkin.z / 255.;
          ax = mix(ax, bx, second);
          ay = mix(ay, by, second);
          az = mix(az, bz, second);
          vec4 p = vec4(position, 1.);
          positionUpdated = vec3(dot(ax, p), dot(ay, p), dot(az, p));
          normalUpdated = vec3(dot(ax.xyz, normal), dot(ay.xyz, normal), dot(az.xyz, normal));
          float fly = crewSkin.w / 255.;
          float gust = length(crewWind.xy);
          float ripple = sin(9. * position.y + 7. * position.x + 6. * crewWind.z + 2.1 * float(crewRow))
            + .5 * sin(17. * position.x - 11. * crewWind.z);
          positionUpdated.xz += fly * (.035 * crewWind.xy + .016 * gust * ripple * normalUpdated.xz);
        }
        vCrewDye = texelFetch(crewFigures, ivec2(${3 * JOINTS.length} + int(crewDress.x + .5), crewRow), 0);
        vCrewAir = vec2(crewDress.y / 255., 1.);
        if (crewSkin.x > 254.) vCrewDye = vec4(1., 1., 1., 0.);
      `,
    };
  }
}
