import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type Bounds2, type FrameContext, type QualityPreset } from '@aos/contracts';

import { filmGradeGLSL } from './filmGrade';
import { sprayGLSL, sprayStations } from './spray';
import { surf, surfCrest, surfSection } from './surf';
import { spumeGLSL } from './waterShader';
import type { SurfaceWind } from './windVisuals';

/**
 * Sheets of thrown water. Every point of a sheet is a parcel on its own ballistic path, so the whole
 * curtain rises, leans over and tears by itself. Drops (particles.ts) fly on from where it breaks up.
 */
export const splashBudget = {
  low: { columns: 18, rows: 9, bursts: 3 },
  medium: { columns: 20, rows: 11, bursts: 5 },
  high: { columns: 22, rows: 14, bursts: 10 },
} as const satisfies Record<QualityPreset, { columns: number; rows: number; bursts: number }>;
const maxBursts = splashBudget.high.bursts;

/** A grid per sheet: across 0–1, along the flight 0–1, and the number of the sheet. */
function sheets(scene: Scene, name: string, count: number, columns: number, rows: number) {
  const mesh = new Mesh(name, scene);
  const positions: number[] = [],
    indices: number[] = [];
  for (let sheet = 0; sheet < count; sheet++)
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= columns; i++) {
        if (i < columns && j < rows) {
          const a = positions.length / 3,
            b = a + columns + 1;
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
        positions.push(i / columns, j / rows, sheet);
      }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  mesh.setEnabled(false);
  return mesh;
}

// The web of the foam map tears a sheet as it thins: holes first, then lace, then beads off the rim.
const fragmentSource = `precision highp float;
varying vec2 weave; varying vec4 sheet;
uniform sampler2D foamMap; uniform vec3 airLight; uniform float veil;
${spumeGLSL}
${filmGradeGLSL}
void main(){
  // Strength, thinning, edge and height of this parcel.
  float whole=sheet.x*sheet.z;
  if(whole<=.004) discard;
  vec3 coarse=texture2D(foamMap,weave).rgb;
  vec3 fine=texture2D(foamMap,weave.yx*2.3+.37).rgb;
  vec3 grain=texture2D(foamMap,weave*5.9+.11).rgb;
  float body=.40*coarse.b+.24*coarse.g+.22*fine.b+.14*grain.g;
  float thin=1.-whole*(1.02-.74*sheet.y*sheet.y);
  float cover=smoothstep(thin-.16,thin+.22,body);
  // Thick water is white and shadowed in its folds. Thin water lets the sea's green through.
  float thick=smoothstep(thin,thin+.42,body);
  float beads=smoothstep(.50,.78,grain.r*.6+fine.r*.5)*smoothstep(.98,.55,thin);
  vec3 lit=spumeLight(airLight.x,airLight.y,airLight.z);
  float fold=.80+.32*smoothstep(.22,.68,.5*fine.b+.3*coarse.b+.2*grain.g)+.10*sheet.w;
  vec3 color=mix(lit*vec3(.58,.80,.82),lit*fold,.45+.55*thick);
  gl_FragColor=vec4(filmGrade(color),max(cover*(.34+.60*thick),.55*beads)*veil);
}`;

// Water flung off rock breaks into threads and mist within a second, so nothing here has a hard rim.
const burstFragment = `precision highp float;
varying vec2 weave; varying vec4 sheet;
uniform sampler2D foamMap; uniform vec3 airLight; uniform float veil;
${spumeGLSL}
void main(){
  float whole=sheet.x*sheet.z;
  if(whole<=.004) discard;
  vec3 puff=texture2D(foamMap,weave*vec2(.8,.9)+.31).rgb;
  vec3 threads=texture2D(foamMap,weave*vec2(2.7,1.3)).rgb;
  vec3 clots=texture2D(foamMap,weave*vec2(2.3,2.1)+.53).rgb;
  vec3 drops=texture2D(foamMap,weave*vec2(7.1,6.3)+.17).rgb;
  float water=.38*puff.b+.20*puff.g+.10*threads.b+.22*clots.b+.16*clots.g;
  float thin=.10+.72*sheet.y;
  float mist=smoothstep(thin-.06,thin+.60,whole*(.20+1.30*water));
  float beads=smoothstep(.46,.86,.6*drops.r+.5*threads.r)*smoothstep(thin-.40,thin+.10,whole*(.4+water));
  float lit=.72+.22*sheet.w+.20*smoothstep(.35,.75,.6*clots.b+.4*puff.b);
  vec3 color=spumeLight(airLight.x,airLight.y,airLight.z)*mix(vec3(.80,.90,.93)*lit,vec3(lit),mist);
  float haze=.34*whole*smoothstep(1.,.35,sheet.y)*(.45+.9*puff.b);
  gl_FragColor=vec4(color,min(.90,max(.88*mist,haze)+.40*beads)*veil);
}`;

function splashMaterial(
  scene: Scene,
  name: string,
  vertexSource: string,
  uniforms: string[],
  fragment = fragmentSource,
) {
  const mat = new ShaderMaterial(
    name,
    scene,
    { vertexSource, fragmentSource: fragment },
    {
      attributes: ['position'],
      uniforms: ['viewProjection', 'wind', 'windSpeed', 'airLight', 'veil', ...uniforms],
      samplers: ['foamMap'],
      needAlphaBlending: true,
    },
  );
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  return mat;
}

/** Launch history and hull stations shared with the drops of the same bow. */
export interface BowLaunches {
  readonly samples: Float32Array;
  readonly wash: Float32Array;
  readonly washStrength: number;
  readonly phase: number;
}

/** The curtains a bow throws up on either side when it drives into a sea. */
export function createBowSplash(scene: Scene, foam: BaseTexture) {
  const mat = splashMaterial(
    scene,
    'bow splash',
    `precision highp float; attribute vec3 position;
uniform mat4 viewProjection; uniform vec2 wind,direction; uniform float windSpeed,seconds,vigour;
uniform sampler2D foamMap;
varying vec2 weave; varying vec4 sheet;
${sprayGLSL}
void main(){
  // Two layers a side: a broad curtain laid outboard, and a taller torn one close to the planks.
  float inner=step(1.5,position.z),side=mod(position.z,2.)<.5?1.:-1.;
  float u=position.x,age=position.y*1.02;
  vec4 birth=launchAt(age);
  float born=seconds-age;
  // From the stem aft along the shoulder of the bow.
  float station=${(sprayStations - 1).toFixed(1)}-u*mix(3.6,2.5,inner);
  int segment=min(int(station),${sprayStations - 2});
  int i=segment+(side>0.?0:${sprayStations});
  vec4 plank=mix(washPoints[i],washPoints[i+1],station-float(segment));
  vec2 across=vec2(direction.y,-direction.x)*side;
  // Broad lobes along the hull and through time. The fragment shader tears the fine crown.
  float lobe=.5+.25*sin(u*8.3+born*3.1+2.*side+1.7*inner)+.25*sin(u*4.7-born*5.3+side+4.*inner);
  float power=vigour*smoothstep(.28,.80,birth.z)*(.74+.40*lobe)*(1.-.40*u);
  float up=(2.0+8.4*power)*mix(.86,1.08,inner);
  float out_=(1.7+5.0*power+2.0*u)*mix(1.12,.62,inner);
  vec3 p=plank.xyz;
  p.xz+=across*(out_*age)-direction*(min(7.,birth.w)*(.40+.34*u)*age);
  p.xz+=wind*(windSpeed*.12*age*age);
  p.y+=-.25+up*age-4.905*age*age;
  float level=plank.y-.35;
  float landed=smoothstep(level-.2,level+.5,p.y);
  p.y=max(p.y,level);
  weave=vec2(u*1.5+.5*side+.27*inner,born*1.35+.4*inner);
  sheet=vec4(smoothstep(.02,.30,power)*landed*smoothstep(.04,.30,washStrength),
             position.y*mix(1.,1.14,inner),smoothstep(0.,.35,1.-u)*smoothstep(-.02,.12,u),clamp((p.y-plank.y)*.3,0.,1.));
  gl_Position=viewProjection*vec4(p,1.);
}`,
    ['direction', 'seconds', 'vigour', 'launches', 'launchPhase', 'washPoints', 'washStrength'],
  );
  mat.setTexture('foamMap', foam);
  let launches: BowLaunches | undefined;
  mat.onBindObservable.add(() => {
    const effect = mat.getEffect();
    if (!launches) return;
    effect.setFloatArray4('launches', launches.samples);
    effect.setFloatArray4('washPoints', launches.wash);
  });
  const direction = { x: 0, y: 1 };
  let mesh: Mesh | undefined, built: QualityPreset | undefined;
  return {
    update(
      ctx: FrameContext,
      quality: QualityPreset,
      from: BowLaunches | undefined,
      headingRad: number,
      wind: SurfaceWind,
      windSpeed: number,
      breaking: number,
      light: { x: number; y: number; z: number },
    ) {
      const { columns, rows } = splashBudget[quality];
      launches = from;
      let strongest = 0;
      if (from) for (let i = 2; i < from.samples.length; i += 4) strongest = Math.max(strongest, from.samples[i]!);
      const on = !!from && !ctx.reducedMotion && columns > 0 && from.washStrength > 0.04 && strongest > 0.36;
      if (on && built !== quality) {
        mesh?.dispose();
        mesh = sheets(scene, 'bow splash', 4, columns, rows);
        mesh.material = mat;
        built = quality;
      }
      mesh?.setEnabled(on);
      if (!on) return;
      direction.x = Math.sin(headingRad);
      direction.y = Math.cos(headingRad);
      mat
        .setVector2('direction', direction)
        .setVector2('wind', wind.down)
        .setVector3('airLight', light)
        .setFloat('windSpeed', windSpeed)
        .setFloat('seconds', ctx.timeSec % 512)
        .setFloat('vigour', 0.68 + 0.62 * clamp(breaking, 0, 1))
        .setFloat('launchPhase', from.phase)
        .setFloat('washStrength', from.washStrength)
        .setFloat('veil', 1);
    },
    dispose() {
      mesh?.dispose();
      mat.dispose();
    },
  };
}

/** A stretch of steep or rocky waterline that breakers burst on. */
export interface BurstSite {
  readonly x: number;
  readonly z: number;
  /** Unit vector out to sea. */
  readonly seaX: number;
  readonly seaZ: number;
  /** Zero to one: how sheer the shore stands and how open it lies. */
  readonly strength: number;
}

const probeM = 24;
/** Sheer, open places on the waterline of a patch, spaced so neighbouring bursts read apart. */
export function burstSites(
  bounds: Bounds2,
  elevationAt: (x: number, z: number) => number,
  openAt: (x: number, z: number) => number,
): BurstSite[] {
  const sites: BurstSite[] = [],
    stride = 16;
  for (let z = bounds.minZ + probeM; z < bounds.maxZ - probeM; z += stride)
    for (let x = bounds.minX + probeM; x < bounds.maxX - probeM; x += stride) {
      const here = elevationAt(x, z);
      if (here > 0 || here < -4.5) continue;
      const dx = elevationAt(x + 8, z) - elevationAt(x - 8, z),
        dz = elevationAt(x, z + 8) - elevationAt(x, z - 8);
      const slope = Math.hypot(dx, dz);
      if (slope < 0.8) continue;
      const seaX = -dx / slope,
        seaZ = -dz / slope;
      // Walk up the bed to the waterline itself.
      let lo = 0,
        hi = 24;
      if (elevationAt(x - seaX * hi, z - seaZ * hi) <= 0) continue;
      for (let i = 0; i < 6; i++) {
        const mid = (lo + hi) / 2;
        if (elevationAt(x - seaX * mid, z - seaZ * mid) > 0) hi = mid;
        else lo = mid;
      }
      const sx = x - seaX * lo,
        sz = z - seaZ * lo;
      const rise = elevationAt(sx - seaX * probeM, sz - seaZ * probeM);
      const strength = clamp((rise - 1.2) / 2.2, 0, 1) * openAt(sx, sz);
      if (strength > 0.12) sites.push({ x: sx, z: sz, seaX, seaZ, strength });
    }
  return sites;
}

/** Seconds from the crest striking the rock until the last of the burst has fallen. */
export const burstSeconds = 2.1;
/** Share of the wave's cycle at which its front reaches the waterline. */
const strikeAt = 0.2;

/** Age and power of the burst at a site, straight from the breakers' own clock. Null between bursts. */
export function burstAt(site: BurstSite, crestsPassed: number, heightM: number, chartX: number, chartZ: number) {
  const crest = surfCrest(0, chartX, chartZ, crestsPassed);
  const n = Math.floor(crest);
  const ageSec = (crest - n - strikeAt) * surf.secondsPerCrest;
  if (ageSec < 0 || ageSec > burstSeconds) return null;
  const power = site.strength * surfSection(n, chartX, chartZ) * clamp(heightM / 1.1, 0, 1.45);
  return power > 0.14 ? { ageSec, power } : null;
}

/** Fans of white water where breakers strike rock and sheer shore. */
export function createShoreBursts(scene: Scene, foam: BaseTexture) {
  const mat = splashMaterial(
    scene,
    'shore bursts',
    `precision highp float; attribute vec3 position;
uniform mat4 viewProjection; uniform vec2 wind; uniform float windSpeed;
uniform vec4 bursts[${maxBursts}],shores[${maxBursts}];
uniform sampler2D foamMap;
varying vec2 weave; varying vec4 sheet;
void main(){
  // Two fans to a burst: a broad one, then a narrow column that climbs out of its middle.
  int i=int(position.z+.5)/2;
  float column=mod(position.z,2.)<.5?0.:1.;
  vec4 burst=bursts[i],shore=shores[i];
  float power=burst.w,u=position.x*2.-1.;
  // The first water off the rock is the top of the fan. The foot leaves last.
  float age=max(0.,burst.z-.12*column-.62*(1.-position.y));
  float seed=fract(shore.w+.41*column),ragged=.62+.62*textureLod(foamMap,vec2(u*mix(.30,.14,column)+seed,seed*1.7),4.).b;
  float dome=1.-.80*u*u;
  float up=(5.0+7.6*power)*mix(.84,1.10,column)*dome*ragged*(.40+.60*position.y);
  vec2 along=vec2(shore.y,-shore.x);
  vec3 p=vec3(burst.x,.12+.35*power,burst.y);
  p.xz+=along*(u*(3.2+6.4*power+(2.0+2.6*power)*age)*mix(1.,.46,column)+column*(seed-.5)*5.*power)+shore.xy*((.6+2.2*power*(1.-u*u))*(.35+age)+.9);
  p.xz+=wind*(windSpeed*.10*age*age);
  p.y+=up*age-4.905*age*age;
  float landed=smoothstep(-.6,.25,p.y);
  p.y=max(p.y,-.3);
  float spent=burst.z*${(1 / burstSeconds).toFixed(5)};
  // Threads of water fan out from the rock along the flight.
  weave=vec2(u*(1.15+.85*power)+seed,position.y*.42-age*.16+seed*3.7);
  sheet=vec4(smoothstep(.10,.30,power)*landed*smoothstep(0.,.08,age)*(1.-smoothstep(.62,1.,spent)),
             clamp(.06+.60*position.y*position.y+.62*spent,0.,1.),1.-smoothstep(.45,1.,abs(u)),clamp(p.y*.22,0.,1.));
  gl_Position=viewProjection*vec4(p,1.);
}`,
    ['bursts', 'shores'],
    burstFragment,
  );
  mat.setTexture('foamMap', foam);
  const bursts = new Float32Array(4 * maxBursts),
    shores = new Float32Array(4 * maxBursts);
  mat.onBindObservable.add(() => {
    const effect = mat.getEffect();
    effect.setFloatArray4('bursts', bursts);
    effect.setFloatArray4('shores', shores);
  });
  let mesh: Mesh | undefined, built: QualityPreset | undefined;
  let sites: readonly BurstSite[] = [];
  let corner = { x: 0, z: 0 };
  const rank = new Float32Array(maxBursts);
  return {
    setSites(next: readonly BurstSite[], minX: number, minZ: number) {
      sites = next;
      corner = { x: minX, z: minZ };
    },
    /** `crestsPassed` and `heightM` are the breakers' own state (surf.ts). Returns the bursts drawn. */
    update(
      ctx: FrameContext,
      quality: QualityPreset,
      crestsPassed: number,
      heightM: number,
      wind: SurfaceWind,
      windSpeed: number,
      light: { x: number; y: number; z: number },
    ): number {
      const limit = splashBudget[quality].bursts,
        reachM = quality === 'high' ? 620 : 420;
      let count = 0;
      if (limit && heightM > 0.3 && !ctx.reducedMotion) {
        const eye = ctx.camera.globalPosition;
        for (let index = 0; index < sites.length; index++) {
          const site = sites[index]!;
          const range = Math.sqrt((site.x - eye.x) ** 2 + (site.z - eye.z) ** 2);
          if (range > reachM) continue;
          const burst = burstAt(
            site,
            crestsPassed,
            heightM,
            (site.x - corner.x) / surf.latticeM,
            (site.z - corner.z) / surf.latticeM,
          );
          if (!burst) continue;
          // Keep the nearest and strongest when more rocks are struck than the preset may draw.
          const power = burst.power * clamp((reachM - range) / 120, 0, 1);
          const score = power / (90 + range);
          let at = count;
          if (count === limit) {
            at = 0;
            for (let i = 1; i < limit; i++) if (rank[i]! < rank[at]!) at = i;
            if (rank[at]! >= score) continue;
          } else count++;
          rank[at] = score;
          bursts.set([site.x, site.z, burst.ageSec, power], 4 * at);
          shores.set([site.seaX, site.seaZ, 0, (index * 0.618034) % 1], 4 * at);
        }
      }
      if (count && built !== quality) {
        mesh?.dispose();
        mesh = sheets(scene, 'shore bursts', 2 * limit, splashBudget[quality].columns, 7);
        mesh.material = mat;
        built = quality;
      }
      mesh?.setEnabled(count > 0);
      if (!count || !mesh) return 0;
      for (let i = count; i < limit; i++) bursts[4 * i + 3] = 0;
      mat
        .setVector2('wind', wind.down)
        .setVector3('airLight', light)
        .setFloat('windSpeed', windSpeed)
        .setFloat('veil', 1);
      return count;
    },
    dispose() {
      mesh?.dispose();
      mat.dispose();
    },
  };
}
