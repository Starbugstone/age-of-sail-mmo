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

class TerrainPigment extends MaterialPluginBase {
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
    return { ubo: [{ name: 'coastTransform', size: 4, type: 'vec4' }], vertex: 'uniform vec4 coastTransform;' };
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
      CUSTOM_FRAGMENT_DEFINITIONS:
        'uniform sampler2D coastPigment; uniform sampler2D coastBiome; uniform sampler2D coastShade; varying vec2 coastMapUV;',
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
        normalW=n;
        vec3 ground=texture2D(coastPigment,p.xz/53.7).rgb;
        vec3 broad=texture2D(coastPigment,p.xz/229.0+vec2(.31,.77)).rgb;
        float bedX=texture2D(coastPigment,vec2(p.z*.73+p.x*.12,p.y+p.z*.09)/24.0).r;
        float bedZ=texture2D(coastPigment,vec2(p.x*.81+p.z*.14,p.y+p.x*.09)/24.0).r;
        float face=(abs(n.x)*bedX+abs(n.z)*bedZ)/max(.001,abs(n.x)+abs(n.z));
        float stratum=mix(face,ground.r,smoothstep(.64,.98,n.y));
        float earth=clamp(sheet.a*.57+broad.g*.29+ground.g*.26,0.0,1.0);
        float turf=smoothstep(.72,.975,n.y+.35*(ground.g-.55)+.20*(broad.b-.5))*smoothstep(2.0,12.0,p.y);
        float strike=p.y+p.x*.095-p.z*.14+2.7*(ground.g-.5)+4.2*(broad.g-.5);
        float beds=smoothstep(.70,1.0,cos(strike*1.35+.60*sin(strike*.47)));
        vec3 rock=mix(vec3(.425,.382,.326),vec3(.81,.727,.601),smoothstep(.13,.88,stratum));
        rock*=1.0-(1.0-smoothstep(.74,.97,n.y))*(.04+.08*ground.b)*beds;
        rock*=.80+.35*broad.g;
        vec3 grass=mix(vec3(.64,.495,.28),vec3(.265,.292,.147),smoothstep(.36,.72,earth));
        grass*=.72+.43*ground.b+.17*broad.r;
        vec3 albedo=mix(rock,grass,turf*(.68+.32*smoothstep(.22,.62,earth)));
        float beach=sheet.b*smoothstep(.82,.99,n.y)*(1.0-smoothstep(4.0,24.0,p.y));
        albedo=mix(albedo,vec3(.855,.754,.564)*(.83+.25*ground.b),beach);
        float dry=smoothstep(.45,3.8,p.y+.8*(ground.g-.5));
        vec2 posts=vec2(textureSize(coastBiome,0));
        vec2 shadeUV=(coastMapUV*posts-.5)/(posts-1.);
        albedo*=1.-.33*texture2D(coastShade,shadeUV).r;
        baseColor.rgb=albedo*mix(vec3(.39,.425,.43),vec3(1.),mix(dry,1.,.51*beach));
      `,
    };
  }
}

export function createTerrain(scene: Scene, f: ElevationField, base: string, canopy: Uint8Array) {
  const mode = scene.getEngine().getCaps().textureFloatLinearFiltering
    ? Texture.BILINEAR_SAMPLINGMODE
    : Texture.NEAREST_SAMPLINGMODE;
  const heights = RawTexture.CreateRTexture(
    f.metres,
    f.width,
    f.height,
    scene,
    false,
    false,
    mode,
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
  const shade = RawTexture.CreateRTexture(
    canopy,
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
  new TerrainPigment(mat, f, heights, biome, shade, pigment);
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
