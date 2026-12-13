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
import { lowestVisibleBedM } from './distance';
import type { ElevationField } from './field';

import { patchGeometry, parentStencil, terrainStrides } from './patch';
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
      // The coast draws before the water. In a partially submerged tile,
      // skip the limestone and vegetation shading below the selection floor.
      CUSTOM_FRAGMENT_MAIN_BEGIN: `if(vPositionW.y < ${lowestVisibleBedM.toFixed(1)}) discard;`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `
        // A grazing film takes the colour of the sky and a tight highlight from the scene lights.
        float grazing=1.-clamp(dot(viewDirectionW,normalW),0.,1.);
        float film=wet*(.32+.68*sand);
        #ifdef FOG
        color.rgb+=film*(.04+.24*grazing*grazing*grazing)*vFogColor;
        // Sky fill lifts the shadowed ridges behind the coast. Scene fog
        // still sets extinction in rain and at the edge of the region.
        float air=.29*smoothstep(325.,2075.,distanceToEye);
        vec3 skylight=mix(vFogColor,vec3(vFogColor.g),.52)*vec3(.82,.93,1.05);
        color.rgb=mix(color.rgb,skylight,air);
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
        float nearFace=1.-smoothstep(320.,1050.,distanceToEye);
        float steep=1.-smoothstep(.59,.91,n.y);
        float bed=ground.r;
        float relief=0.;
        float fissure=0.;
        float mottling=ground.g;
        if(coastDetail>.5){
          // Project both cliff faces in metres. The strata run across the whole
          // escarpment, even after the fine chips have averaged out offshore.
          float height=p.y+.11*p.x-.16*p.z;
          vec2 drift=.12*broad.rg+.018*ground.gb;
          vec4 bx=texture2D(coastPigment,vec2(p.z/79.,height/58.)+drift);
          vec4 bz=texture2D(coastPigment,vec2(p.x/83.,height/51.)+drift);
          vec2 w=n.xz*n.xz;
          vec4 layers=mix(bx,bz,w.y/max(.001,w.x+w.y));
          // Cross joints interrupt long seams. Broken faces take finer
          // relief along the strike than the intact shelves above them.
          vec2 wall=vec2(dot(p.xz,vec2(.73,.68)),height);
          vec4 chips=texture2D(coastPigment,vec2(wall.x+.26*wall.y,wall.y-.19*wall.x)/28.7+.032*layers.gb);
          float broken=.15+.50*smoothstep(.33,.69,layers.g+.31*(broad.g-.5));
          bed=mix(ground.r,mix(layers.r,chips.r,broken),steep);
          relief=2.*mix(layers.a,chips.a,broken)-1.;
          fissure=(1.-smoothstep(.3,.51,bed))*smoothstep(.24,.55,1.-chips.r);
          mottling=mix(ground.g,layers.g,steep);
        }
        // Thin ledges hold scrub between the bare faces. Keep the underlying
        // olive grass intact as the scrub thins on dry, sunny slopes.
        float brush=.62*ground.b+.38*mottling-.5;
        float pockets=sheet.a+.21*(broad.g-.5)+.25*(ground.g-.5)+.46*brush;
        float soil=smoothstep(.62,.86,n.y+.32*brush+.13*(mottling-.5));
        float cover=soil*smoothstep(1.7,10.,p.y)*smoothstep(.09,.36,pockets);
        float ledge=smoothstep(.36,.58,pockets)*smoothstep(.46,.79,n.y);
        cover+=.79*ledge*(1.-cover)*smoothstep(.46,.64,mottling+.21*brush)*smoothstep(3.,10.,p.y);
        // A fresh fracture shows the pale interior, while older joints and
        // seepage streaks on the same bed retain a cooler mineral stain.
        vec3 weathered=vec3(.428,.415,.406);
        vec3 chalk=vec3(.894,.814,.693);
        vec3 limestone=mix(weathered,chalk,smoothstep(.32,.68,bed+.071*steep+.1*brush));
        limestone*=limestoneWash(broad.g,mottling);
        limestone*=1.-.38*fissure*steep;
        float leaf=pockets+.13*n.z+.12*(ground.b-.5);
        float lush=smoothstep(.19,.62,leaf);
        vec3 herb=mix(vec3(.635,.51,.285),vec3(.23,.303,.174),lush);
        float thicket=smoothstep(-.135,.145,brush+.14*(leaf-.5));
        herb*=.84+.32*thicket+.12*(ground.b-.5);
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
        albedo*=1.-.57*texture2D(coastShade,shadeUV).r;
        baseColor.rgb=albedo;

        // A prefiltered signed slope perturbs the local face along the projected bedding axis.
        vec3 uphill=mix(vec3(0.,0.,1.),vec3(.11,1.,-.16),steep);
        vec3 tangent=uphill-n*dot(uphill,n);
        tangent*=inversesqrt(max(.00001,dot(tangent,tangent)));
        float pitch=mix(2.*ground.a-1.,relief,steep)*(.23+.42*steep)*(1.-.33*cover)*(1.-.86*sand);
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
  const lods = terrainStrides.map((stride, level) => {
    const mesh = new Mesh(`Rock shelf 1:${stride}`, scene);
    const { positions, indices } = patchGeometry(f.region.cellsPerChunk, stride, f.spacing);
    const geom = new VertexData();
    geom.positions = positions;
    const normals = new Float32Array(positions.length);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geom.normals = normals;
    geom.indices = indices;
    geom.applyToMesh(mesh);
    const parent = parentStencil(positions, f.region.cellsPerChunk, f.spacing, terrainStrides[level + 1] ?? stride);
    mesh.setVerticesData('parentX', parent.x, false, 4);
    mesh.setVerticesData('parentZ', parent.z, false, 4);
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
