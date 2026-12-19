import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type FrameContext, type QualityPreset, type WaveSampler } from '@aos/contracts';

const RING = 8;
const CONTACTS = 16;
const SITES = RING + CONTACTS + 4;
export const IMPACT_SEC = 17.45;
const STROKES = { low: 10, medium: 36, high: 60 };

/** One transparent draw. The first quad lies on the current water slope, the
 * others are broken sheets, mist and ballistic droplets. All derive their age
 * from the same clock as the bones, including on the very first paused frame. */
function createPool(scene: Scene) {
  const mesh = new Mesh('Kraken wash', scene);
  const positions = [],
    indices = [];
  for (let i = 0; i < SITES * STROKES.high; i++) {
    const j = i * 4;
    positions.push(-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i);
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  const draw = mesh.subMeshes[0]!;
  draw.setBoundingInfo(mesh.getBoundingInfo());
  const material = new ShaderMaterial(
    mesh.name,
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      uniform mat4 view,projection;
      uniform vec4 station[${SITES}], burst[${SITES}];
      uniform float clock;
      varying vec2 uv;
      varying float kind, opacity, seed, age;
      float rnd(float k) {
        k=fract(k*.1031); k*=k+33.33; return fract(k*(k+k));
      }
      void main(){
        float id=position.z;
        int site=int(mod(id,${SITES}.));
        vec4 mark=station[site], b=burst[site];
        vec3 p=mark.xyz;
        uv=position.xy;
        seed=rnd(id+17.);
        kind=floor(id/${SITES}.);
        opacity=b.z;
        age=clock;
        if(opacity<.002 || (kind>.5 && b.w<.04)){
          gl_Position=vec4(2.,2.,2.,1.); return;
        }
        if(kind<.5){
          vec2 offset=uv*mark.w;
          p.xz+=offset;
          p.y+=.076+dot(offset,b.xy);
          gl_Position=projection*view*vec4(p,1.);
          return;
        }
        float mist=1.-step(5.5,kind);
        // Fixed launch times. Varying the phase with the strength of the
        // surge makes the droplets teleport as the limb accelerates.
        float hit=step(${RING + CONTACTS}.0,float(site));
        float speed=mix(2.4+7.25*b.w, 14.3,hit)*(.5+.5*seed);
        float interval=.204*speed;
        float ageS=clock-${IMPACT_SEC}-.01*(float(site)-${RING + CONTACTS}.)-.09*rnd(id*2.3);
        age=mix(fract(clock/(.46+seed*.82)+rnd(id*3.1)),clamp(ageS/interval,0.,1.),hit);
        float a=6.28318*rnd(id*4.2+51.);
        vec2 axis=vec2(sin(a),cos(a));
        vec2 spread=axis*(.24+.85*rnd(id+4.));
        float t=age*interval;
        p.xz+=mix(mark.w*(.14+.59*age),(.32+age*9.8),hit)*spread;
        p.y+=t*(speed-4.905*t)+.06;
        vec4 eye=view*vec4(p,1.);
        vec2 direction=(mat3(view)*vec3(spread.x,speed-9.81*t,spread.y)).xy;
        float radius=mix(.026+.062*seed, .54+.87*age, mist)*(.54+1.04*b.w+.27*hit);
        eye.xy+=radius*(uv+(.22-.16*mist)*dot(direction,uv)*direction/max(.1,length(direction)));
        opacity*=mix(1.,.64,mist)*smoothstep(0.,.09,age)*(1.-smoothstep(.64,1.,age));
        gl_Position=projection*eye;
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv;
      varying float kind,opacity,seed,age;
      uniform float darkness;
      float hash(vec2 p){
        vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));
        v+=dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),u.x),u.y);
      }
      void main(){
        float r=length(uv);
        float alpha=opacity;
        vec3 foam=mix(vec3(.86,.95,.97),vec3(.28,.42,.55),darkness);
        if(kind<.5){
          vec2 p=uv*vec2(1.,1.13);
          vec2 flow=vec2(cos(.93*age+seed*11.),sin(1.17*age));
          float distortion=noise(5.*p+flow+seed*19.);
          float grain=noise(18.*p+2.6*distortion+flow);
          float froth=noise(38.*p+4.*grain+seed*.5);
          float lace=.53*grain+.31*distortion+.16*froth;
          float d=r+.31*(distortion-.5)+.19*(grain-.5);
          float rim=1.-smoothstep(.015,.149,abs(d-.62-.065*sin(age*2.7+seed*60.)));
          float cap=smoothstep(.35,.76,lace);
          alpha*=(1.-smoothstep(.48,.96,r))*(.21+.65*cap+.48*rim);
          foam=mix(vec3(.05,.4,.45)*(1.-.72*darkness),foam,smoothstep(.23,.68,lace+.28*rim));
        }else{
          alpha*=max(0.,1.-r*r);
          if(kind<5.5)alpha*=1.24*noise(4.5*uv+seed*7.);
        }
        gl_FragColor=vec4(foam,alpha);
      }`,
    },
    {
      attributes: ['position'],
      uniforms: ['view', 'projection', 'clock', 'station', 'burst', 'darkness'],
      needAlphaBlending: true,
    },
  );
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  mesh.material = material;
  return { mesh, draw, material };
}

function pulse(t: number, centre: number, width: number) {
  const u = clamp(1 - Math.abs(t - centre) / width, 0, 1);
  return u * u * (3 - 2 * u);
}

export function createWash(scene: Scene, waves: WaveSampler, root: TransformNode, skeleton: Skeleton) {
  const { mesh, draw, material } = createPool(scene);
  const station = new Array<number>(SITES * 4).fill(0);
  const burst = new Array<number>(SITES * 4).fill(0);
  const bones = new Map(skeleton.bones.map((b) => [b.name, b.getTransformNode()!]));
  const arms = ['Palp', 'Hunter', 'Guard', 'Crest'].flatMap((name) =>
    ['L', 'R'].map((side) =>
      [...bones]
        .filter(([key]) => key.startsWith(name + '.' + side + '.'))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, node]) => node),
    ),
  );
  const crown = bones.get('Crown')!;
  const mantle = bones.get('Mantle')!;
  const falling = [21, 17, 13, 9].map((j) =>
    bones
      .get('Hunter.L.' + String(j).padStart(2, '0'))!
      .computeWorldMatrix(true)
      .getTranslation()
      .subtractInPlace(root.position),
  );
  let time = 0,
    count = 0;
  function stamp(index: number, x: number, z: number, radius: number, opacity: number, strength: number, arm?: number) {
    if (opacity < 0.01) return;
    const { height, normal } = waves.sample(x, z, time);
    if (arm !== undefined) opacity *= 1 - clamp(Math.abs(height - arm) / (radius * 0.73) - 0.32, 0, 1);
    if (opacity < 0.01) return;
    // Every joint keeps its own noise seed when another slips under a wave.
    const k = 4 * index;
    count++;
    station[k] = x;
    station[k + 1] = height;
    station[k + 2] = z;
    station[k + 3] = radius;
    burst[k] = -normal.x / Math.max(0.35, normal.y);
    burst[k + 1] = -normal.z / Math.max(0.35, normal.y);
    burst[k + 2] = opacity;
    burst[k + 3] = strength;
  }
  return {
    mesh,
    impact: falling[0]!,
    visibleSites: () => count,
    update(ctx: FrameContext, quality: QualityPreset, t: number) {
      count = 0;
      time = ctx.timeSec;
      burst.fill(0);
      const calm = !!ctx.reducedMotion;
      const surge = calm ? 0 : pulse(t, 3.14, 1.65) + pulse(t, 24.48, 1.63);
      const blow = calm ? 0 : pulse(t, 17.92, 1.08);
      const strength = calm ? 0 : 0.11 + 0.78 * surge + 0.35 * blow;
      // The capture clock can step through multiple poses before a render.
      // Refresh each chain once so all proximal probes see those joints.
      mantle.computeWorldMatrix(true);
      const head = crown.getAbsolutePosition();
      const hood = mantle.getAbsolutePosition();
      // On the roll, water spills off the mantle several metres from the
      // arm roots. Follow whichever part is straddling the waterline.
      const weight = clamp(-head.y / 7, 0, 1);
      const force = clamp(1 + hood.y / 7, 0, 1) * (0.94 * surge + 0.84);
      const ring = 4.4 + surge * 1.6;
      for (let j = 0; j < RING; j++) {
        const angle = (j * 2 * Math.PI) / RING;
        stamp(
          j,
          head.x + (hood.x - head.x) * weight + ring * Math.sin(angle),
          head.z + (hood.z - head.z) * weight + ring * Math.cos(angle),
          3.7 + 2.34 * surge,
          force,
          strength,
        );
      }
      for (let i = 0; i < arms.length; i++) {
        const arm = arms[i]!;
        arm.at(-1)!.computeWorldMatrix(true);
        // A curled tip can cross the surface twice. Track one crossing in
        // either half of the chain, including the first and last feeler.
        for (let half = 0; half < 2; half++) {
          const middle = Math.floor(arm.length * 0.53);
          const end = half ? arm.length : middle;
          let probe = arm[half ? middle : 2]!.getAbsolutePosition();
          for (let j = half ? middle + 1 : 3; j < end; j++) {
            const next = arm[j]!.getAbsolutePosition();
            if (Math.abs(next.y) < Math.abs(probe.y)) probe = next;
          }
          if (Math.abs(probe.y) > 5) continue;
          stamp(i * 2 + half + RING, probe.x, probe.z, half ? 2.75 : 4.12, 0.87, strength, probe.y);
        }
      }
      // The water thrown up by the slap stays at the impact points even after the arm lifts.
      for (let i = 0; i < falling.length; i++) {
        const p = falling[i]!;
        const age = t - IMPACT_SEC - i * 0.01;
        if (age < 0 || age > 3.42) continue;
        const attack = 1 - pulse(age, 3.42, 2.84);
        stamp(
          i + RING + CONTACTS,
          p.x + root.position.x,
          p.z + root.position.z,
          3.14 + age * 2.51,
          attack,
          0.31 + 0.79 * pulse(age, 0.84, 1.29),
        );
      }
      mesh.setEnabled(count > 0);
      if (!count) return;
      draw.indexCount = SITES * (calm ? 1 : STROKES[quality]) * 6;
      material
        .setArray4('station', station)
        .setArray4('burst', burst)
        .setFloat('clock', t)
        .setFloat('darkness', ctx.lampLevel ?? 0);
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
