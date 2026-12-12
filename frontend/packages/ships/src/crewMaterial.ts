import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';

/** Use the ship's normal PBR light/fog path, including its mesh-scoped point lights. */
export class CrewMaterial extends MaterialPluginBase {
  constructor(material: PBRMaterial) {
    super(material, 'Deck figures', 180, {}, true, true);
  }

  balance = { x: 0, z: 0 };
  override getUniforms() {
    return { ubo: [{ name: 'deckBalance', size: 2, type: 'vec2' }], vertex: 'uniform vec2 deckBalance;' };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat2('deckBalance', this.balance.x, this.balance.z);
  }
  override getAttributes(attributes: string[]): void {
    attributes.push('crewPose', 'crewLivery');
  }

  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'fragment') {
      // Only a directional source sets below the sea. Lanterns and skylight retain their own values.
      return Object.fromEntries(
        [0, 1, 2, 3].map((i) => [
          `CUSTOM_LIGHT${i}_COLOR`,
          `
        #ifdef DIRLIGHT${i}
          diffuse${i}.rgb *= smoothstep(-0.08, 0.04, -normalize(light${i}.vLightData.xyz).y);
        #endif
      `,
        ]),
      );
    }
    return {
      CUSTOM_VERTEX_DEFINITIONS: `
        attribute vec4 crewPose;
        attribute vec3 crewLivery;
        mat2 crewRotate(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
      `,
      CUSTOM_VERTEX_UPDATE_POSITION: `
        // The GLB vertex colour stores joint ID and attachment weight in linear space.
        int joint = int(floor(color.r * 10.0 + 0.5));
        float w = color.g;
        colorUpdated = vec4(1.);
        float outfit = crewLivery.x;
        uvUpdated.y -= outfit * 0.25;
        // Deepen the boot and sash shadows. Separate the watch's linen and dyed caps at sailing distance.
        float cloth=floor(uvUpdated.x*8.);
        float shade=.74+.32*smoothstep(.05,1.23,position.y);
        if(cloth==0. && outfit<2.5) shade*=1.24;
        if(cloth==3. || cloth==4.) colorUpdated.rgb*=vec3(1.35,1.07,.91);
        colorUpdated.rgb*=shade;
        float stride = crewLivery.y * sign(position.x) * (1.-smoothstep(0.10,0.82,position.y));
        positionUpdated.z += 0.15 * stride;
        positionUpdated.y += 0.047 * max(0.,stride);
        if (joint == 1 || joint == 2 || joint == 3 || joint == 5 || joint == 6 || (joint == 9 && w > .99)) {
          float angle = crewPose.z * smoothstep(0.35, 1.1, position.y);
          positionUpdated.yz = vec2(0.82,0.) + crewRotate(angle) * (positionUpdated.yz - vec2(0.82,0.));
          normalUpdated.yz = crewRotate(angle) * normalUpdated.yz;
        }
        if (joint == 2) {
          float angle = crewPose.w * (outfit > 2.5 ? 0.22 : 1.);
          positionUpdated.xz = crewRotate(angle) * positionUpdated.xz;
          normalUpdated.xz = crewRotate(angle) * normalUpdated.xz;
        } else if (joint == 3 || joint == 9) {
          float lifted = position.x < 0. && crewLivery.z >= 0. ? min(crewPose.y, 0.09) : crewPose.y;
          positionUpdated.yz += w * vec2(lifted, crewPose.x);
          if (joint == 9 && crewLivery.z < 0.5) positionUpdated = vec3(0.);
        } else if (joint == 4 || joint == 5) {
          mat2 wheel = crewRotate(crewPose.w * w);
          positionUpdated.xy = vec2(0.,1.04) + wheel * (positionUpdated.xy - vec2(0.,1.04));
          normalUpdated.xy = wheel * normalUpdated.xy;
        } else if (joint == 6 || joint == 8) {
          mat2 tiller = crewRotate(0.52 * crewPose.w * w);
          vec2 pintle = vec2(-0.18,-0.84);
          positionUpdated.xz = pintle + tiller * (positionUpdated.xz - pintle);
          normalUpdated.xz = tiller * normalUpdated.xz;
        }
        #ifdef THIN_INSTANCES
          if(joint==1 || joint==2 || joint==3 || joint==5 || joint==6){
            vec2 brace=vec2(dot(world0.xz,deckBalance),dot(world2.xz,deckBalance));
            float free=joint==1 || joint==2 ? 1. : 1.-w;
            float upper=free*max(position.y-.71,0.);
            positionUpdated.xz+=upper*brace;
            positionUpdated.y-=upper*dot(brace,brace)*.5;
            normalUpdated=normalize(normalUpdated+free*vec3(brace.x*normalUpdated.y,-dot(brace,normalUpdated.xz),brace.y*normalUpdated.y));
          }
        #endif
      `,
    };
  }
}
