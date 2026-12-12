import { ThinEngine } from '@babylonjs/core/Engines/thinEngine';
import { oliveShade } from './groundShade';
import { Constants } from '@babylonjs/core/Engines/constants';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { InstanceBatch } from './batches';
import type { ElevationField } from './field';

import { patchGeometry, parentStencil } from './patch';
import { limestoneWashGLSL } from './limestone';

class TerrainPigment extends MaterialPluginBase {
  detail = 1;
  constructor(
    mat: StandardMaterial,
    private readonly field: ElevationField,
    private readonly heights: RawTexture,
    private readonly biome: RawTexture,
    private readonly shade: RawTexture,
    private readonly pigment: Texture,
  ) {
    super(mat, 'Coastal pigment', 301, {}, true, true);
  }

  override getSamplers(names: string[]) {
    names.push('coastHeight', 'coastBiome', 'coastPigment', 'coastShade');
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'coastTransform', size: 4, type: 'vec4' },
        { name: 'coastDetail', size: 1, type: 'float' },
      ],
      vertex: 'uniform vec4 coastTransform;',
      fragment: 'uniform float coastDetail;',
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    const f = this.field;
    buffer.updateFloat4(
      'coastTransform',
      f.bounds.minX - f.spacing * 0.5,
      f.bounds.minZ - f.spacing * 0.5,
      1 / (f.width * f.spacing),
      1 / (f.height * f.spacing),
    );
    buffer.updateFloat('coastDetail', this.detail);
    buffer.setTexture('coastHeight', this.heights);
    buffer.setTexture('coastBiome', this.biome);
    buffer.setTexture('coastShade', this.shade);
    buffer.setTexture('coastPigment', this.pigment);
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'uniform highp sampler2D coastHeight; varying vec2 coastMapUV;',
        CUSTOM_VERTEX_UPDATE_POSITION: `
        vec2 coastXZ=positionUpdated.xz;
        #ifdef INSTANCES
        coastXZ+=world3.xz;
        #endif
        vec2 coastUV=(coastXZ-coastTransform.xy)*coastTransform.zw;
        positionUpdated.y=texture2D(coastHeight,coastUV).r;
        #ifdef INSTANCES
        float change=patchMorph(world3.xz,sceneryRange.x);
        if(change>0.){
          vec3 parentHeight=vec3(
            texture2D(coastHeight,coastUV+vec2(parentX.x,parentZ.x)*coastTransform.zw).r,
            texture2D(coastHeight,coastUV+vec2(parentX.y,parentZ.y)*coastTransform.zw).r,
            texture2D(coastHeight,coastUV+vec2(parentX.z,parentZ.z)*coastTransform.zw).r);
          vec3 weights=vec3(parentX.w,parentZ.w,1.-parentX.w-parentZ.w);
          positionUpdated.y=mix(positionUpdated.y,dot(parentHeight,weights),change);
        }
        #endif
        // Roll distant relief into the horizon before the outer batch leaves view.
        // Shared posts receive the same curve on either side of a tile boundary.
        float recession=smoothstep(.76*landFocus.w,landFocus.w,distance(coastXZ,landFocus.xy));
        positionUpdated.y=mix(positionUpdated.y,min(-12.,positionUpdated.y),recession);
        coastMapUV=coastUV;
      `,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `uniform sampler2D coastPigment; uniform sampler2D coastBiome; uniform sampler2D coastShade; varying vec2 coastMapUV;
        ${limestoneWashGLSL}`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
        // A grazing film takes the colour of the sky and a tight highlight from the scene lights.
        float grazing=1.-clamp(dot(viewDirectionW,normalW),0.,1.);
        float film=wet*(.32+.68*sand);
        #ifdef FOG
        color.rgb+=film*(.04+.24*grazing*grazing*grazing)*vFogColor;
        #endif
        #ifdef SPECULARTERM
        color.rgb+=film*specularBase*.23;
        #endif
      `,
      // Fully extinguished slopes would still cover the storm deck with opaque fog colour.
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
        #ifdef FOG
        if(vFogInfos.x==FOGMODE_EXP2 && vFogInfos.w>0.00022 && fog<.10){
          float noise=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
          if(noise>=smoothstep(.012,.10,fog)) discard;
        }
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        vec3 p=vPositionW;
        vec4 sheet=texture2D(coastBiome,coastMapUV);
        vec2 faceSlope=sheet.rg*2.0-1.0;
        vec3 n=normalize(vec3(faceSlope.x,sqrt(max(.002,1.0-dot(faceSlope,faceSlope))),faceSlope.y));
        // A broad wash runs across tile boundaries. The shorter marks turn onto the cliff face.
        vec3 broad;vec4 ground;
        sampleLimestone(coastPigment,p.xz,broad,ground);
        float distanceToEye=distance(vEyePosition.xyz,p);
        float upland=smoothstep(800.,2600.,distanceToEye)*smoothstep(8.,65.,p.y);
        float nearFace=1.-smoothstep(320.,1050.,distanceToEye);
        float bed=ground.r;
        float relief=0.;
        float fissure=0.;
        float mottling=ground.g;
        if(coastDetail>.5){
          vec2 bedding=vec2(dot(p.xz,vec2(.11,-.16)),p.y);
          vec2 drift=.14*broad.rg+.035*ground.gb;
          vec4 bx=texture2D(coastPigment,vec2(p.z*.88,bedding.y+bedding.x)/33.+drift);
          vec4 bz=texture2D(coastPigment,vec2(p.x*.91,bedding.y+bedding.x)/33.+drift);
          vec2 pigment=mix(bx.ra,bz.ra,abs(n.z)/max(.001,abs(n.x)+abs(n.z)));
          bed=mix(.56+.20*(broad.g-.5),pigment.x,mix(.30,.15,upland)+.70*nearFace);
          relief=(2.*pigment.y-1.)*nearFace;
          // Cross joints cut the shallow beds. Irregular hanging ledges break long horizontal seams.
          vec2 wall=vec2(dot(p.xz,vec2(.73,.68)),p.y+.09*p.x-.13*p.z);
          vec4 chips=texture2D(coastPigment,wall/10.7+ground.gb*.19);
          float seam=smoothstep(.43,.69,1.-chips.r+.14*(ground.b-.5));
          fissure=seam*smoothstep(.27,.56,1.-bed)*nearFace;
          relief+=nearFace*(chips.a-.5)*.81;
          mottling=mix(ground.g,chips.g,nearFace*.68);
        }
        float steep=1.-smoothstep(.59,.94,n.y+.16*(mottling-.5));
        float strata=mix(ground.r,bed,.45+.55*steep);
        float pockets=sheet.a+.34*(broad.g-.5)+.26*(ground.g-.5)-.16*steep;
        float soil=smoothstep(.58,.88,n.y+.18*(ground.g-.5)+.12*(broad.b-.5));
        float cover=soil*smoothstep(1.7,10.,p.y)*smoothstep(.14,.58,pockets);
        // Exposed fractures show the pale interior of the bed above weathered ledges.
        vec3 fresh=mix(vec3(.665,.623,.555),vec3(.75,.702,.63),steep);
        vec3 limestone=mix(vec3(.283,.253,.196),fresh,smoothstep(.16,.82,strata));
        float fracture=smoothstep(.22,.70,strata)*(.45+.55*steep)*(1.-smoothstep(.12,.60,cover));
        limestone=mix(limestone,vec3(.681,.647,.590),.36*fracture);
        float exposed=smoothstep(.15,.50,steep)*smoothstep(.43,.64,strata);
        vec3 cream=mix(vec3(.682,.660,.640),vec3(.725,.668,.565),smoothstep(.62,.72,broad.g));
        limestone=mix(limestone,cream,exposed);
        limestone*=mix(vec3(.80,.76,.69),vec3(1.),smoothstep(.20,.58,bed));
        limestone*=limestoneWash(broad.g,ground.g);
        limestone*=mix(vec3(1.),vec3(.46,.51,.51),fissure*(.35+.65*steep));
        limestone+=vec3(.075,.071,.061)*nearFace*smoothstep(.47,.67,bed)*steep;
        float dry=clamp(.06-.18*n.z+.28*(broad.r-.5),0.,1.);
        float leaf=sheet.a+.30*(broad.g-.5)+.24*(ground.g-.5)+.10*(ground.b-.5)-dry;
        float lush=smoothstep(.12,.62,leaf);
        vec3 herb=mix(vec3(.64,.515,.30),vec3(.42,.465,.28),smoothstep(0.,.55,lush));
        herb=mix(herb,vec3(.265,.315,.154),smoothstep(.45,1.,lush));
        herb*=.96+.20*(ground.b-.5)+.14*(broad.g-.5);
        float thicket=smoothstep(.30,.63,.61*ground.b+.39*mottling+.18*(leaf-.5));
        herb*=mix(vec3(.71,.76,.70),vec3(1.19,1.14,1.01),thicket);
        vec3 albedo=mix(limestone,herb,cover);
        float ledge=smoothstep(.30,.63,pockets)*smoothstep(.49,.75,n.y)*nearFace;
        albedo=mix(albedo,vec3(.293,.327,.16),ledge*(1.-cover)*smoothstep(.42,.69,mottling));
        float sand=sheet.b*smoothstep(.77,.98,n.y)*(1.-smoothstep(4.,24.,p.y));
        float shell=ground.b;
        if(coastDetail>.5){
          float grain=texture2D(coastPigment,vec2(p.x*.73+p.z*.68,p.z*.73-p.x*.68)/4.3).b;
          shell=mix(shell,grain,max(step(1.5,coastDetail),nearFace*(1.-smoothstep(3.,5.,p.y))));
        }
        float wet=1.-smoothstep(.48,2.55,p.y+.77*(ground.g-.5)+.35*(broad.r-.5));
        vec3 sandColor=mix(vec3(.69,.58,.42),vec3(.91,.83,.66),clamp(.48+.65*(ground.g-.5)+.82*(shell-.5),0.,1.));
        albedo=mix(albedo,.983*sandColor,sand);
        albedo*=mix(vec3(1.),mix(vec3(.39,.46,.47),vec3(.60,.61,.57),sand),wet);
        vec2 posts=vec2(textureSize(coastBiome,0));
        vec2 shadeUV=(coastMapUV*posts-.5)/(posts-1.);
        albedo*=1.-.57*texture2D(coastShade,shadeUV).r;
        baseColor.rgb=albedo;

        // A prefiltered signed slope perturbs the local face along the projected bedding axis.
        vec3 uphill=mix(vec3(0.,0.,1.),vec3(.11,1.,-.16),steep);
        vec3 tangent=uphill-n*dot(uphill,n);
        tangent*=inversesqrt(max(.00001,dot(tangent,tangent)));
        float pitch=mix(2.*ground.a-1.,relief,steep)*(.21+.50*steep)*(1.-.18*cover)*(1.-.86*sand);
        normalW=normalize(n-tangent*pitch*step(.5,coastDetail));
      `,
    };
  }
}

export function createTerrain(scene: Scene, f: ElevationField, base: string, canopy: Uint8Array) {
  // Mesh vertices coincide with posts. Read their exact heights on every GPU.
  const heights = RawTexture.CreateRTexture(
    f.metres,
    f.width,
    f.height,
    scene,
    false,
    false,
    Texture.NEAREST_SAMPLINGMODE,
    Constants.TEXTURETYPE_FLOAT,
  );
  heights.name = 'Region elevation (metres)';
  const pixels = new Uint8Array(f.width * f.height * 4);
  for (let z = 0; z < f.height; z++)
    for (let x = 0; x < f.width; x++) {
      const k = z * f.width + x;
      const dx = f.metres[k + (x > 0 ? -1 : 0)]! - f.metres[k + (x < f.width - 1 ? 1 : 0)]!;
      const dz = f.metres[k + (z > 0 ? -f.width : 0)]! - f.metres[k + (z < f.height - 1 ? f.width : 0)]!;
      const length = Math.hypot(dx, 2 * f.spacing, dz);
      pixels[k * 4] = Math.round(127.5 * (1 + dx / length));
      pixels[k * 4 + 1] = Math.round(127.5 * (1 + dz / length));
      pixels[k * 4 + 2] = (f.surface[k]! >> 4) * 17;
      pixels[k * 4 + 3] = (f.surface[k]! & 15) * 17;
    }
  const biome = RawTexture.CreateRGBATexture(
    pixels,
    f.width,
    f.height,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  const contacts = oliveShade(f, canopy);
  const shade = RawTexture.CreateRTexture(
    contacts.pixels,
    f.width - 1,
    f.height - 1,
    scene,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
  );
  for (const texture of [heights, biome, shade]) texture.wrapU = texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const pigment = new Texture(base + 'earth.png', scene);
  const mat = new StandardMaterial('Limestone, maquis and sand', scene);
  mat.specularColor = Color3.Black();
  const surface = new TerrainPigment(mat, f, heights, biome, shade, pigment);
  const lods = [1, 4, 8].map((stride) => {
    const mesh = new Mesh(`Rock shelf 1:${stride}`, scene);
    const { positions, indices } = patchGeometry(f.region.cellsPerChunk, stride, f.spacing);
    const geom = new VertexData();
    geom.positions = positions;
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geom.normals = normals;
    geom.indices = indices;
    geom.applyToMesh(mesh);
    const parent = parentStencil(positions, f.region.cellsPerChunk, f.spacing, stride === 1 ? 4 : 8);
    mesh.setVerticesData('parentX', parent.x, false, 4);
    mesh.setVerticesData('parentZ', parent.z, false, 4);
    mesh.material = mat;
    return new InstanceBatch(mesh, 361);
  });
  return {
    heights,
    pigment,
    shadeOlives(trees: readonly { x: number; z: number; sx: number }[]) {
      const patch = contacts.update(trees);
      if (!patch) return;
      const engine = scene.getEngine(),
        texture = shade.getInternalTexture();
      if (engine instanceof ThinEngine && texture) {
        engine.updateTextureData(texture, patch.data, patch.x, patch.z, patch.w, patch.h);
      } else shade.update(contacts.pixels);
    },
    surface,
    material: mat,
    lods,
    biome,
    dispose() {
      for (const b of lods) b.mesh.dispose();
      mat.dispose();
      heights.dispose();
      biome.dispose();
      shade.dispose();
      pigment.dispose();
    },
  };
}
