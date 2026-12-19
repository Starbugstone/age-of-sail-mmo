import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type FrameContext, type QualityPreset, type Vec2, type WaveSampler } from '@aos/contracts';

import { IMPACT_SEC, PLUNGE_SEC } from './choreography';
import type { HullPull } from './grip';
import { WRIST, type Recovery } from './recovery';

const RING = 8;
const CONTACTS = 16;
const SLAP = RING + CONTACTS;
const LIFT = SLAP + WRIST.length;
const CREST = LIFT + WRIST.length;
const TRAIL = 6;
const STROKES = { low: 10, medium: 36, high: 60 };

/** One transparent draw. The first quad lies on the current water slope, the
 * others are broken sheets, mist and ballistic droplets. All derive their age
 * from the same clock as the bones, including on the very first paused frame. */
function createPool(scene: Scene, sites: number) {
  const mesh = new Mesh('Kraken wash', scene);
  const positions = [],
    indices = [];
  for (let i = 0; i < sites * STROKES.high; i++) {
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
      uniform vec4 station[${sites}], burst[${sites}], stroke[${WRIST.length * 2}];
      uniform float clock;
      varying vec2 uv;
      varying float kind, opacity, seed, age;
      float rnd(float k) {
        k=fract(k*.1031); k*=k+33.33; return fract(k*(k+k));
      }
      void main(){
        int site=int(mod(position.z,${sites}.));
        kind=floor(position.z/${sites}.);
        // Keep the original sea spray's seeds unchanged in the fight.
        float id=site<${LIFT} ? kind*${LIFT}.+float(site) : ${LIFT * STROKES.high}.+position.z;
        vec4 mark=station[site], b=burst[site];
        vec3 p=mark.xyz;
        uv=position.xy;
        seed=rnd(id+17.);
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
        float hit=step(${SLAP}.,float(site))*(1.-step(${CREST}.,float(site)));
        vec4 crossing=stroke[clamp(site-${SLAP},0,${WRIST.length * 2 - 1})];
        float lifting=step(${LIFT}.,float(site))*hit;
        float speed=mix(2.4+7.25*b.w,7.1+4.8*crossing.w,hit)*(.42+.58*seed)*(1.-.26*lifting);
        float interval=.204*speed;
        float ageS=clock-crossing.z-.10*rnd(id*2.3);
        age=mix(fract(clock/(.46+seed*.82)+rnd(id*3.1)),clamp(ageS/interval,0.,1.),hit);
        float a=6.28318*rnd(id*4.2+51.);
        vec2 axis=vec2(sin(a),cos(a));
        vec2 spread=axis*(.24+.85*rnd(id+4.));
        float t=age*interval;
        // A blade of water peels away from both sides of the falling arm.
        // Overlap adjacent entry segments, then let the sheet break into mist.
        vec2 tangent=crossing.xy/max(.01,length(crossing.xy));
        vec2 normal=vec2(-tangent.y,tangent.x);
        float lateral=(rnd(id+22.)<.5?-1.:1.)*(2.+5.7*rnd(id+48.))*(1.-.44*lifting);
        vec2 fan=crossing.xy*(rnd(id+67.)-.5)*1.44+normal*lateral*(.04+t)+spread*(.7+1.6*t);
        p.xz+=mix(mark.w*(.14+.59*age)*spread,fan,hit);
        spread=mix(spread,normal*lateral,hit);
        p.y+=t*(speed-4.905*t)+.06;
        vec4 eye=view*vec4(p,1.);
        vec2 direction=(mat3(view)*vec3(spread.x,speed-9.81*t,spread.y)).xy;
        float radius=mix(.029+.061*seed, .63+1.18*age, mist)*(.54+.94*b.w+.25*hit);
        eye.xy+=radius*(uv+(.22-.16*mist)*dot(direction,uv)*direction/max(.1,length(direction)));
        opacity*=mix(1.,.53,mist)*smoothstep(0.,.09,age)*(1.-smoothstep(.64,1.,age));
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
      uniforms: ['view', 'projection', 'clock', 'station', 'burst', 'stroke', 'darkness'],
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

export function createWash(
  scene: Scene,
  waves: WaveSampler,
  root: TransformNode,
  skeleton: Skeleton,
  seek: (t: number) => void,
  verticalSpeed: (n: TransformNode, t: number) => number,
  battle: boolean,
) {
  const sites = battle ? CREST + TRAIL : LIFT;
  const { mesh, draw, material } = createPool(scene, sites);
  const station = new Array<number>(sites * 4).fill(0);
  const burst = new Array<number>(sites * 4).fill(0);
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
  // Sample each part of the wrist as it meets still water, before orienting
  // the root. The sheet stays at those contacts even as the arm retracts.
  const wrist = WRIST.map((i) => bones.get('Hunter.L.' + String(i).padStart(2, '0'))!);
  const hunter = arms.find((arm) => arm.includes(wrist[0]!))!;
  const falling = wrist.map(() => ({ x: 0, z: 0, time: Infinity, speed: 0 }));
  const stroke = new Array<number>(WRIST.length * 8).fill(0);
  const last = wrist.map(() => ({ x: 0, y: 0, z: 0 }));
  for (let f = -10; f <= 32; f++) {
    const t = IMPACT_SEC + f / 60;
    seek(t);
    wrist[0]!.computeWorldMatrix(true);
    for (let i = 0; i < wrist.length; i++) {
      const p = wrist[i]!.getAbsolutePosition(),
        a = last[i]!,
        hit = falling[i]!;
      if (a.y > 0 && p.y <= 0 && hit.time === Infinity) {
        const u = a.y / (a.y - p.y);
        hit.x = a.x + (p.x - a.x) * u;
        hit.z = a.z + (p.z - a.z) * u;
        hit.time = t - (1 - u) / 60;
        hit.speed = (a.y - p.y) * 60;
      }
      a.x = p.x;
      a.y = p.y;
      a.z = p.z;
    }
  }
  let time = 0,
    count = 0;
  function stamp(index: number, x: number, z: number, radius: number, opacity: number, strength: number, arm?: number) {
    if (opacity < 0.01) return;
    const { height, normal } = waves.sample(x, z, time);
    if (arm !== undefined) {
      const clearance = arm - height;
      opacity *= 1 - clamp(Math.abs(clearance) / (radius * 0.51) - 0.28, 0, 1);
      strength *= clamp((clearance + 0.38) / 0.44, 0, 1) * clamp((0.88 - clearance) / 0.48, 0, 1);
    }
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
    update(
      ctx: FrameContext,
      quality: QualityPreset,
      t: number,
      slap: boolean,
      plunge: Vec2,
      armClock: { second: number; rate: number; caught: boolean },
      pull: HullPull,
      wake: Recovery,
    ) {
      count = 0;
      time = ctx.timeSec;
      burst.fill(0);
      const calm = !!ctx.reducedMotion;
      const surge = calm ? 0 : pulse(t, 3.14, 1.65) + pulse(t, 24.48, 1.63);
      const blow = calm || !slap ? 0 : pulse(t, 17.92, 1.08);
      // Leave a widening slick where the mantle entered, with no trailing
      // jets once the body is submerged. It fades before the next breach.
      const settle = calm || t < PLUNGE_SEC ? 0 : 1 - pulse(t, PLUNGE_SEC, 0.84);
      const strength = calm ? 0 : (0.11 + 0.78 * surge + 0.35 * blow) * (1 - settle);
      // The capture clock can step through multiple poses before a render.
      // Refresh each chain once so all proximal probes see those joints.
      mantle.computeWorldMatrix(true);
      const head = crown.getAbsolutePosition();
      const hood = mantle.getAbsolutePosition();
      // On the roll, water spills off the mantle several metres from the
      // arm roots. Follow whichever part is straddling the waterline.
      const weight = clamp(-head.y / 7, 0, 1);
      const force =
        clamp(1 + hood.y / 7, 0, 1) * (0.94 * surge + 0.84) * (1 - settle) + settle * 0.77 * pulse(t, 25.24, 2.7);
      const spread = settle * Math.max(0, t - PLUNGE_SEC);
      const ring = 4.4 + surge * 1.6 + spread * 0.78;
      const centreX = (head.x + (hood.x - head.x) * weight) * (1 - settle) + (root.position.x + plunge.x) * settle;
      const centreZ = (head.z + (hood.z - head.z) * weight) * (1 - settle) + (root.position.z + plunge.z) * settle;
      for (let j = 0; j < RING; j++) {
        const angle = (j * 2 * Math.PI) / RING;
        stamp(
          j,
          centreX + ring * Math.sin(angle),
          centreZ + ring * Math.cos(angle),
          3.7 + 2.34 * surge + spread * 1.1,
          force,
          strength,
        );
      }
      if (pull && !calm) {
        // The attacking tip is below the hull. Trace the wet span from
        // the rail to where the middle of the arm actually enters the sea.
        hunter.at(-1)!.computeWorldMatrix(true);
        const mid = hunter[9]!.getAbsolutePosition();
        const water = waves.sample(mid.x, mid.z, time).height;
        let edge = 6;
        for (let i = 6; i < 15; i++) edge += clamp(hunter[i]!.getAbsolutePosition().y - water + 0.5, 0, 1);
        const k = Math.floor(edge);
        const a = hunter[k]!.getAbsolutePosition(),
          b = hunter[k + 1]!.getAbsolutePosition();
        const dx = a.x + (b.x - a.x) * (edge - k) - pull.x;
        const dz = a.z + (b.z - a.z) * (edge - k) - pull.z;
        for (let i = 0; i < TRAIL; i++) {
          const u = i / (TRAIL - 1);
          const crest = pull.age + pull.released - (1 - u) * 0.4;
          const rush = pulse(crest, 0.32, 0.38) + pulse(crest, 2.92, 0.58);
          const bend = 0.18 * Math.sin(Math.PI * u);
          const froth = pull.froth * clamp(crest / 0.24, 0, 1) * (1 - 0.34 * Math.sin(Math.PI * u));
          stamp(
            CREST + i,
            pull.x + u * dx + bend * pull.dx,
            pull.z + u * dz + bend * pull.dz,
            3.62 + 0.95 * rush,
            froth * (0.8 + 0.34 * rush),
            froth * (0.36 + 0.42 * rush),
          );
        }
      }
      for (let i = 0; i < arms.length; i++) {
        const arm = arms[i]!;
        arm.at(-1)!.computeWorldMatrix(true);
        // A curled tip can cross the surface twice. Track one crossing in
        // either half of the chain, including the first and last feeler.
        for (let half = 0; half < 2; half++) {
          const middle = Math.floor(arm.length * 0.53);
          const end = half ? arm.length : middle;
          let node = arm[half ? middle : 2]!;
          for (let j = half ? middle + 1 : 3; j < end; j++) {
            const other = arm[j]!;
            if (Math.abs(other.getAbsolutePosition().y) < Math.abs(node.getAbsolutePosition().y)) node = other;
          }
          const probe = node.getAbsolutePosition();
          if (Math.abs(probe.y) > 4) continue;
          // A slow graze leaves just a surface boil. Airborne drops require
          // this joint to be moving through its own local waterline.
          const independent = armClock.caught && arm !== hunter;
          // A caught wrist has its own measured emergence below.
          const speed = independent
            ? verticalSpeed(node, t)
            : armClock.caught
              ? 0
              : verticalSpeed(node, armClock.second) * armClock.rate;
          const local = calm ? 0 : clamp((speed - 1.4) * 0.046, 0, 0.38);
          stamp(i * 2 + half + RING, probe.x, probe.z, half ? 2.75 : 4.12, 0.87, local, probe.y);
        }
      }
      // The water thrown up by the slap stays at the impact points even after the arm lifts.
      const c = Math.cos(root.rotation.y),
        s = Math.sin(root.rotation.y);
      for (let i = 0; slap && i < falling.length; i++) {
        const p = falling[i]!;
        const age = t - p.time;
        if (age < 0 || age > 3.42) continue;
        const previous = falling[i - 1];
        const neighbour = falling[i + 1];
        const a = previous && previous.time !== Infinity ? previous : p,
          b = neighbour && neighbour.time !== Infinity ? neighbour : p;
        const scale = a === p || b === p ? 1 : 0.5;
        const dx = (b.x - a.x) * scale,
          dz = (b.z - a.z) * scale;
        stroke[4 * i] = dx * c + dz * s;
        stroke[4 * i + 1] = dz * c - dx * s;
        stroke[4 * i + 2] = p.time;
        stroke[4 * i + 3] = clamp(p.speed / 50, 0, 1);
        const attack = 1 - pulse(age, 3.42, 2.84);
        stamp(
          i + RING + CONTACTS,
          p.x * c + p.z * s + root.position.x,
          p.z * c - p.x * s + root.position.z,
          2.75 + age * 2.1,
          attack * 0.89,
          0.32 + 0.59 * pulse(age, 0.47, 0.86),
        );
      }
      // The wrist can lift while spray from the original impact is still
      // falling. Both sheets stay at their own water crossings.
      if (wake && !calm)
        for (let i = 0; i < wake.crossings.length; i++) {
          const p = wake.crossings[i]!;
          const age = wake.clock - p.time;
          if (age < 0 || age > 2.35) continue;
          const k = 4 * (WRIST.length + i);
          const scale = 2.5 / Math.max(2.5, Math.hypot(p.dx, p.dz));
          const dx = p.dx * scale,
            dz = p.dz * scale;
          stroke[k] = dx * c + dz * s;
          stroke[k + 1] = dz * c - dx * s;
          stroke[k + 2] = t - age;
          stroke[k + 3] = clamp(p.speed / 27, 0, 1);
          const weight = clamp(p.speed / 13, 0, 1) * clamp(age / 0.13, 0, 1) * (1 - pulse(age, 2.35, 1.94));
          stamp(
            LIFT + i,
            p.x * c + p.z * s + root.position.x,
            p.z * c - p.x * s + root.position.z,
            2.25 + 1.8 * age,
            0.87 * weight,
            0.42 + 0.39 * pulse(age, 0.46, 0.72),
          );
        }
      mesh.setEnabled(count > 0);
      if (!count) return;
      draw.indexCount = (calm ? LIFT : sites * STROKES[quality]) * 6;
      material
        .setArray4('station', station)
        .setArray4('burst', burst)
        .setArray4('stroke', stroke)
        .setFloat('clock', t)
        .setFloat('darkness', ctx.lampLevel ?? 0);
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
