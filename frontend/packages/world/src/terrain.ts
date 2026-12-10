import type { EnvironmentSystem } from '@aos/contracts';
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

import { patchGeometry } from './patch';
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
    private readonly environment?: EnvironmentSystem,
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
        { name: 'coastSun', size: 4, type: 'vec4' },
      ],
      vertex: 'uniform vec4 coastTransform;',
      fragment: 'uniform float coastDetail; uniform vec4 coastSun;',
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
    const sun = this.environment?.lightDirection;
    buffer.updateFloat4('coastSun', sun?.x ?? 0, sun?.y ?? 1, sun?.z ?? 0, this.environment?.directDaylight ?? 1);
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
        coastMapUV=coastUV;
      `,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `uniform sampler2D coastPigment; uniform sampler2D coastBiome; uniform sampler2D coastShade; varying vec2 coastMapUV;
         ${limestoneWashGLSL}`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
        // Exposed calcite catches direct sun and the open sky. The porous matrix supplies the shade colour.
        float grains=mix(smoothstep(.20,.75,strata),.49,smoothstep(180.,850.,distanceToEye));
        float calcite=(1.-sand)*(1.-wet)*(1.-smoothstep(.07,.65,cover))*grains;
        calcite*=mix(.84,1.10,smoothstep(.25,.74,deposit));
        float facing=max(0.,dot(normalW,coastSun.xyz));
        vec3 skyGrain=mix(vec3(.076,.116,.207),vec3(.108,.13,.175),upland);
        vec3 grainLight=vec3(.27,.23,.18)*facing*(.49+.51*max(0.,coastSun.y))+skyGrain*(.5+.5*normalW.y)*(1.+.36*(1.-facing));
        color.rgb+=calcite*coastSun.w*contact*(1.-.62*ridgeShade.x)*grainLight;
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
        // Average distant scrub and slope over the hillside while preserving the original beach posts.
        float distanceToEye=distance(vEyePosition.xyz,p);
        float materialDistance=smoothstep(220.,1100.,distanceToEye);
        float upland=materialDistance*smoothstep(4.,20.,p.y);
        vec4 sheet=textureLod(coastBiome,coastMapUV,3.8*upland);
        vec2 faceSlope=sheet.rg*2.0-1.0;
        vec3 n=normalize(vec3(faceSlope.x,sqrt(max(.002,1.0-dot(faceSlope,faceSlope))),faceSlope.y));
        // A broad wash runs across tile boundaries. The shorter marks turn onto the cliff face.
        vec3 broad;vec4 ground;
        sampleLimestone(coastPigment,p.xz,broad,ground);
        // The local pigment averages out before the larger deposits that cross the hillside.
        ground=mix(ground,vec4(.56,.50,.48,.50),.86*materialDistance);
        float deposit=broad.g;
        if(coastDetail>.5) deposit=textureLod(coastPigment,p.xz/1370.+vec2(.17,.61),4.+2.*materialDistance).g;
        broad.g=mix(broad.g,deposit,.72*upland);
        float nearFace=1.-smoothstep(320.,1050.,distanceToEye);
        float bed=ground.r;
        float relief=0.;
        if(coastDetail>.5){
          vec2 bedding=vec2(dot(p.xz,vec2(.11,-.16)),p.y);
          vec2 drift=.14*broad.rg+.035*ground.gb;
          vec4 bx=texture2D(coastPigment,vec2(p.z*.88,bedding.y+bedding.x)/33.+drift);
          vec4 bz=texture2D(coastPigment,vec2(p.x*.91,bedding.y+bedding.x)/33.+drift);
          vec2 pigment=mix(bx.ra,bz.ra,abs(n.z)/max(.001,abs(n.x)+abs(n.z)));
          bed=mix(.56+.20*(broad.g-.5),pigment.x,.15*(1.-upland)+.85*nearFace);
          relief=(2.*pigment.y-1.)*nearFace;
        }
        float steep=1.-smoothstep(.59,.93,n.y);
        float strata=mix(ground.r,bed,.45+.55*steep);
        float pockets=sheet.a+.34*(broad.g-.5)+.26*(ground.g-.5)-.16*steep;
        pockets-=upland*(.52*(broad.g-.5)+.78*(deposit-.5));
        float soil=smoothstep(.58-.11*upland,.88+.07*upland,n.y-.15*upland+.18*(ground.g-.5)+.12*(broad.b-.5));
        float cover=soil*smoothstep(1.7,10.,p.y)*smoothstep(.14,.58,pockets);
        float stand=mix(cover,sheet.a-.70*(deposit-.5),.40*upland);
        cover=mix(cover,smoothstep(.12,.66,stand),upland);
        // Exposed fractures show the pale interior of the bed above weathered ledges.
        vec3 fresh=mix(vec3(.665,.628,.54),vec3(.75,.712,.625),steep);
        vec3 limestone=mix(vec3(.283,.253,.196),fresh,smoothstep(.16,.82,strata));
        float fracture=smoothstep(.22,.70,strata)*(.45+.55*steep)*(1.-smoothstep(.12,.60,cover));
        limestone=mix(limestone,vec3(.683,.646,.569),.36*fracture);
        limestone*=mix(vec3(.80,.76,.69),vec3(1.),smoothstep(.20,.58,bed));
        limestone*=exposedBedWash(broad.g,ground.g);
        float dry=clamp(.06-.18*n.z+.28*(broad.r-.5),0.,1.);
        float leaf=sheet.a+.30*(broad.g-.5)+.24*(ground.g-.5)+.10*(ground.b-.5)-dry;
        float lush=smoothstep(.12,.62,leaf);
        vec3 herb=mix(vec3(.64,.515,.30),vec3(.42,.465,.28),smoothstep(0.,.55,lush));
        herb=mix(herb,vec3(.265,.315,.154),smoothstep(.45,1.,lush));
        herb*=.96+.20*(ground.b-.5)+.14*(broad.g-.5);
        vec3 albedo=mix(limestone,herb,cover);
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
        float contact=1.-.41*texture2D(coastShade,shadeUV).r;
        albedo*=contact;
        baseColor.rgb=albedo;

        // A prefiltered signed slope perturbs the local face along the projected bedding axis.
        vec3 uphill=mix(vec3(0.,0.,1.),vec3(.11,1.,-.16),steep);
        vec3 tangent=uphill-n*dot(uphill,n);
        tangent*=inversesqrt(max(.00001,dot(tangent,tangent)));
        float pitch=mix(2.*ground.a-1.,relief,steep)*(.21+.50*steep)*(1.-.18*cover)*(1.-.86*sand);
        // A distant pixel covers faces with several tilts.
        vec3 meanNormal=n;
        meanNormal.xz*=1.-.54*materialDistance;
        normalW=normalize(meanNormal-tangent*pitch*(1.-upland)*step(.5,coastDetail));
      `,
    };
  }
}

export function createTerrain(
  scene: Scene,
  f: ElevationField,
  base: string,
  canopy: Uint8Array,
  environment?: EnvironmentSystem,
) {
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
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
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
  const surface = new TerrainPigment(mat, f, heights, biome, shade, pigment, environment);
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
    mesh.material = mat;
    return new InstanceBatch(mesh, 361);
  });
  return {
    heights,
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
