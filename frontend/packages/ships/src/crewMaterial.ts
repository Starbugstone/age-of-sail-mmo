import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { SkipperLook } from '@aos/contracts';
import { bindSternLanterns, sternLanternGlsl, sternLanternUniforms, type SternLanterns } from './sternLanterns';

// Captain's row in crew_loft.py. Hair occupies the upper part of the leather swatch.
const coat = Color3.FromHexString('#23425b').toLinearSpace(true);
const scarf = Color3.FromHexString('#ecdab5').toLinearSpace(true);
const skin = Color3.FromHexString('#bf805a').toLinearSpace(true);
const hair = Color3.FromHexString('#4e3c30').toLinearSpace(true);

function dye(ratio: Color3, base: Color3, hex?: string) {
  if (!hex) {
    ratio.setAll(1);
    return;
  }
  ratio.fromHexString(hex).toLinearSpaceToRef(ratio, true);
  ratio.set(ratio.r / base.r, ratio.g / base.g, ratio.b / base.b);
}

/** Use the ship's normal PBR light/fog path, including its mesh-scoped point lights. */
export class CrewMaterial extends MaterialPluginBase {
  constructor(
    material: PBRMaterial,
    private readonly stern?: SternLanterns,
  ) {
    super(material, 'Deck figures', 180, {}, true, true);
  }

  balance = { x: 0, z: 0 };
  private skipper: SkipperLook | null = null;
  private readonly coat = Color3.White();
  private readonly sash = Color3.White();
  private readonly skin = Color3.White();
  private readonly hair = Color3.White();

  setSkipper(look: SkipperLook | null = null) {
    if (this.skipper === look) return;
    this.skipper = look;
    dye(this.coat, coat, look?.coat);
    dye(this.sash, scarf, look?.sash);
    dye(this.skin, skin, look?.skin);
    dye(this.hair, hair, look?.hair);
  }

  override getUniforms() {
    return {
      ubo: [
        { name: 'deckBalance', size: 2, type: 'vec2' },
        { name: 'skipperParts', size: 4, type: 'vec4' },
        { name: 'skipperCoat', size: 3, type: 'vec3' },
        { name: 'skipperSash', size: 3, type: 'vec3' },
        { name: 'skipperSkin', size: 3, type: 'vec3' },
        { name: 'skipperHair', size: 3, type: 'vec3' },
        ...sternLanternUniforms.ubo,
      ],
      vertex: `
        uniform vec2 deckBalance;
        uniform vec4 skipperParts;
        uniform vec3 skipperCoat, skipperSash, skipperSkin, skipperHair;
      `,
      fragment: sternLanternUniforms.fragment,
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat2('deckBalance', this.balance.x, this.balance.z);
    const look = this.skipper;
    buffer.updateFloat4(
      'skipperParts',
      look ? (look.female ? 2 : 1) : 0,
      Number(look?.hat ?? true),
      Number(look?.beard ?? true),
      Number(look?.queue ?? true),
    );
    buffer.updateColor3('skipperCoat', this.coat);
    buffer.updateColor3('skipperSash', this.sash);
    buffer.updateColor3('skipperSkin', this.skin);
    buffer.updateColor3('skipperHair', this.hair);
    bindSternLanterns(buffer, this.stern);
  }
  override getAttributes(attributes: string[]): void {
    attributes.push('crewPose', 'crewLivery');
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
        // Pale hair needs ratios well above one. Keep them out of the vertex colour
        // and multiply the linear, painted atlas sample before lighting.
        CUSTOM_FRAGMENT_DEFINITIONS: 'varying vec3 vSkipperTint;' + sternLanternGlsl.definitions,
        CUSTOM_FRAGMENT_BEFORE_LIGHTS: 'surfaceAlbedo *= vSkipperTint;',
        CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: sternLanternGlsl.apply(),
      };
    }
    return {
      CUSTOM_VERTEX_DEFINITIONS: `
        attribute vec4 crewPose;
        attribute vec4 crewLivery;
        varying vec3 vSkipperTint;
        mat2 crewRotate(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
      `,
      CUSTOM_VERTEX_UPDATE_POSITION: `
        // The GLB vertex colour stores joint ID and attachment weight in linear space.
        int joint = int(floor(color.r * 10.0 + 0.5));
        float w = color.g;
        colorUpdated = vec4(1.);
        float outfit = crewLivery.x;
        uvUpdated.y -= outfit * 0.25;
        int region = outfit == 3. && skipperParts.x > .5 ? int(floor(color.b * 10. + .5)) : 0;
        bool sash = region == 2 || region == 8;
        vSkipperTint = vec3(1.);
        if (region == 1) vSkipperTint = skipperCoat;
        else if (sash) vSkipperTint = skipperSash;
        else if (region == 3) vSkipperTint = skipperSkin;
        else if (region == 4 || region == 6 || region == 7) vSkipperTint = skipperHair;
        // Fit the near and distant cuts alike. Leave the helm hardware and the gripping hands in place.
        if (outfit == 3. && skipperParts.x > 1.5) {
          if (joint == 2) {
            float jaw = (1. - smoothstep(1.465,1.556,position.y)) * smoothstep(.015,.09,position.z);
            float nose = (1. - smoothstep(.012,.029,abs(position.y-1.532))) * smoothstep(.116,.149,position.z);
            float mouth = (1. - smoothstep(.003,.011,abs(position.y-1.49)))
              * (1. - smoothstep(.018,.035,abs(position.x))) * smoothstep(.087,.114,position.z);
            positionUpdated.x *= 1. - .145 * jaw - .08 * nose;
            positionUpdated.y += .016 * jaw + .0045 * mouth * smoothstep(.004,.023,abs(position.x));
            positionUpdated.z -= .011 * jaw + .014 * nose - .003 * mouth;
            colorUpdated.rgb *= mix(vec3(1.),vec3(.98,.73,.77),mouth);
            if (region == 4 || region == 7 || region == 8) {
              // The eyebrows share the hair swatch. Lengthen only the locks behind the temples.
              float locks = 1. - smoothstep(.055,.095,position.z);
              float ends = locks * (1. - smoothstep(1.42,1.63,position.y));
              positionUpdated.y -= .074 * ends;
              positionUpdated.x *= 1. + .15 * ends;
              positionUpdated.y += .004 * (1. - locks) * (1. - smoothstep(1.59,1.61,position.y));
            }
          } else if (joint == 1 || joint == 3 || joint == 5 || joint == 6) {
            float fitted = (joint == 1 ? 1. : 1. - w) * smoothstep(.80,1.03,position.y);
            positionUpdated.x *= 1. - .12 * fitted;
            positionUpdated.z += fitted * .024 * smoothstep(.05,.13,position.z)
              * (1. - smoothstep(0.,.17,abs(position.y - 1.23)));
          }
        }
        // Deepen the boot and sash shadows. Separate the watch's linen and dyed caps at sailing distance.
        float cloth=floor(uvUpdated.x*8.);
        float shade=.74+.32*smoothstep(.05,1.23,position.y);
        if(cloth==0. && outfit<2.5) shade*=1.24;
        if(cloth==3. || (cloth==4. && !sash)) colorUpdated.rgb*=vec3(1.35,1.07,.91);
        colorUpdated.rgb*=shade;
        bool patrol = crewLivery.z < -1.5;
        float side = sign(position.x);
        float leg = 1.-smoothstep(0.15,0.82,position.y);
        float stride = crewLivery.y * side;
        if (patrol) {
          float swing = max(0., crewLivery.w * side);
          positionUpdated.z += leg * stride;
          positionUpdated.y += leg * .09 * swing + (1.-leg) * .037 * abs(crewLivery.w);
          if (joint == 1 || joint == 2 || joint == 3) {
            // Shift weight over the supporting shoe, leading with the opposite shoulder.
            float upper = joint == 1 ? smoothstep(.84,1.28,position.y) : 1.;
            float twist = clamp(-.47 * crewLivery.y, -.15, .15) * upper;
            mat2 turn = crewRotate(joint == 2 ? .18 * twist : twist);
            positionUpdated.xz = turn * positionUpdated.xz;
            normalUpdated.xz = turn * normalUpdated.xz;
            positionUpdated.x -= .026 * crewLivery.w * upper;
          }
        } else {
          positionUpdated.z += leg * 0.15 * stride;
          positionUpdated.y += leg * 0.047 * max(0.,stride);
        }
        if (joint == 1 || joint == 2 || joint == 3 || joint == 5 || joint == 6 || (joint == 9 && w > .99)) {
          float angle = crewPose.z * smoothstep(0.35, 1.1, position.y);
          if (joint == 5 || joint == 6) angle *= 1.-w;
          positionUpdated.yz = vec2(0.82,0.) + crewRotate(angle) * (positionUpdated.yz - vec2(0.82,0.));
          normalUpdated.yz = crewRotate(angle) * normalUpdated.yz;
        }
        if (joint == 2) {
          float angle = outfit > 2.5 ? crewPose.x + .22 * crewPose.w : crewPose.w;
          positionUpdated.xz = crewRotate(angle) * positionUpdated.xz;
          normalUpdated.xz = crewRotate(angle) * normalUpdated.xz;
        } else if (joint == 3 || joint == 9) {
          float lifted = position.x < 0. && (patrol || crewLivery.z >= 0.) ? min(crewPose.y, 0.09) : crewPose.y;
          positionUpdated.yz += w * vec2(lifted, crewPose.x);
          if (joint == 3 && (patrol || crewLivery.z == 0.)) {
            // Clear the hips on the backswing. Bend the raised elbow out to shade the eyes.
            positionUpdated.x += side * w * .12 * smoothstep(.05,.21,-lifted);
            if (patrol) positionUpdated.z -= .76 * w * stride;
            float elbow = 4. * w * (1.-w) * smoothstep(.18,.5,lifted);
            positionUpdated += elbow * vec3(.095,-.13,.17);
          }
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
        // One region per triangle. Collapse after posing and bracing so no edge can reopen.
        if ((region == 5 && skipperParts.y < .5) ||
            (region == 6 && skipperParts.z < .5) ||
            ((region == 7 || region == 8) && skipperParts.w < .5)) positionUpdated = vec3(0.);
      `,
    };
  }
}
