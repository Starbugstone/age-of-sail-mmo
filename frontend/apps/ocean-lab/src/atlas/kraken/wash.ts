import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import {
  clamp,
  smooth,
  type FrameContext,
  type QualityPreset,
  type Vec2,
  type Vec3,
  type WaveSampler,
} from '@aos/contracts';

import { IMPACT_SEC, PLUNGE_SEC } from './choreography';
import type { HullPull } from './grip';
import type { Stage } from './action';
import { TOPPLE_SEC } from './poise';
import { landing, strikeTurn } from './reach';
import { WRIST, type Recovery } from './recovery';

const RING = 8;
const CONTACTS = 16;
const SLAP = RING + CONTACTS;
const LIFT = SLAP + WRIST.length;
const CREST = LIFT + WRIST.length;
const TRAIL = 6;
const MARK = CREST + TRAIL;
const RIPPLES = 16;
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
      uniform vec2 tangent[${CONTACTS}];
      uniform float clock;
      varying vec2 uv, sea;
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
        sea=vec2(0.);
        if(opacity<.002 || (kind>.5 && b.w<.04)){
          gl_Position=vec4(2.,2.,2.,1.); return;
        }
        if(kind<.5){
          // A level arm drags out a long seam. As it turns upright the
          // horizontal projection vanishes continuously, leaving just the tip.
          vec2 offset=uv;
          if(site>=${RING} && site<${SLAP}){
            vec2 along=tangent[site-${RING}];
            offset=(.62+.34*b.w)*uv+.92*along*dot(along,uv);
          }
          offset*=mark.w;
          p.xz+=offset;
          sea=p.xz-vec2(-.37,.17)*clock;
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
        float speed=mix(2.4+7.25*b.w,9.3+5.9*crossing.w,hit)*(.42+.58*seed)*(1.-.39*lifting);
        float interval=.204*speed;
        float ageS=clock-crossing.z-.10*rnd(id*2.3);
        age=mix(fract(clock/(.46+seed*.82)+rnd(id*3.1)),clamp(ageS/interval,0.,1.),hit);
        float a=6.28318*rnd(id*4.2+51.);
        vec2 axis=vec2(sin(a),cos(a));
        vec2 spread=axis*(.24+.85*rnd(id+4.));
        float t=age*interval;
        // A blade of water peels away from both sides of the falling arm.
        // Overlap adjacent entry segments, then let the sheet break into mist.
        vec2 along=crossing.xy/max(.01,length(crossing.xy));
        vec2 normal=vec2(-along.y,along.x);
        if(hit>.5 && kind<2.5){
          // The two lips of the splash leave the sea as a continuous
          // curtain. Give each strip a different ballistic crest and lean.
          float side=kind<1.5?-1.:1.;
          float h=uv.y*.5+.5;
          float v=(8.5+4.1*crossing.w)*(.77+.35*seed)*(1.-.42*lifting);
          float elapsed=max(0.,ageS);
          float crest=max(0.,elapsed*(v-4.905*elapsed));
          float outward=elapsed*(2.9+3.1*seed)*(1.-.45*lifting);
          vec2 offset=crossing.xy*uv.x*(1.17+.9*elapsed)+side*normal*(.42+(.32+.68*h)*outward);
          p.xz+=offset;
          p.y+=mix(clamp(dot(b.xy,offset),-1.,1.)-.45,crest,h);
          age=elapsed;
          opacity*=smoothstep(0.,.09,elapsed)*(1.-smoothstep(.35,1.49,elapsed));
          kind=-1.;
          gl_Position=projection*view*vec4(p,1.);
          return;
        }
        float lateral=(rnd(id+22.)<.5?-1.:1.)*(2.6+6.6*rnd(id+48.))*(1.-.48*lifting);
        vec2 fan=crossing.xy*(rnd(id+67.)-.5)*1.44+normal*lateral*(.04+t)+spread*(.7+1.6*t);
        p.xz+=mix(mark.w*(.14+.59*age)*spread,fan,hit);
        spread=mix(spread,normal*lateral,hit);
        p.y+=t*(speed-4.905*t)+.06;
        vec4 eye=view*vec4(p,1.);
        vec2 direction=(mat3(view)*vec3(spread.x,speed-9.81*t,spread.y)).xy;
        float droplet=.027+.063*rnd(id*3.1+41.);
        float radius=mix(droplet, .63+1.18*age+.58*hit, mist)*(.54+.94*b.w+.25*hit);
        eye.xy+=radius*(uv+(.22-.16*mist)*dot(direction,uv)*direction/max(.1,length(direction)));
        opacity*=mix(1.,.53,mist)*smoothstep(0.,.09,age)*(1.-smoothstep(.64,1.,age));
        gl_Position=projection*eye;
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv, sea;
      varying float kind,opacity,seed,age;
      uniform float darkness; uniform vec3 whiteLight;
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
        vec3 foam=whiteLight;
        if(kind<-.5){
          // Streaks climb the sheet, breaking through its thinning edge.
          vec2 flow=uv*vec2(5.,2.)+vec2(seed*35.,-age*3.);
          float tear=noise(flow);
          float spray=noise(flow*vec2(3.2,5.6)+tear*1.45);
          float water=.55*tear+.34*spray+.11*noise(35.*uv+tear);
          float lip=smoothstep(.04,.44,water-.25*uv.y-.18*age);
          alpha*=.83*lip*(1.-smoothstep(.38,1.,abs(uv.x)))*(1.-smoothstep(.53,1.,uv.y));
          alpha*=smoothstep(-1.,-.47,uv.y+.23*(spray-.5));
          foam*=.46+.33*water+.21*smoothstep(-.86,.24,uv.y);
        }else if(kind<.5){
          // Texture the passing water in metres. Adjacent patches share
          // the same streaks even when the arm swings over the surface.
          vec2 flow=mat2(.8,.6,-.6,.8)*sea;
          float eddy=noise(flow*vec2(.55,1.2)+.14*age);
          float lace=noise(flow*vec2(1.7,3.8)+1.4*eddy);
          float fleck=noise(flow*vec2(5.,8.)+2.1*lace+.38*age);
          float air=.37*eddy+.4*lace+.23*fleck;
          float fringe=r+.36*(.5-eddy)+.22*(.5-lace);
          alpha*=(1.-smoothstep(.19,.97,fringe))*(.12+1.03*smoothstep(.31,.71,air));
          foam=mix(vec3(.05,.38,.43)*(1.-.72*darkness),foam,smoothstep(.35,.63,air+.1*fleck));
        }else{
          alpha*=max(0.,1.-r*r);
          if(kind<5.5){
            float plume=noise(4.5*uv+seed*7.);
            alpha*=plume*(.42+.92*noise(17.*uv+plume*2.+age));
          }else{
            // A stream starts breaking into beads on the way up. Keep
            // their positions stable on the falling part of the arc.
            float beads=noise(uv*4.+seed*21.);
            alpha*=mix(1.,smoothstep(.24,.76,beads),smoothstep(.01,.32,age));
          }
        }
        gl_FragColor=vec4(foam,min(1.,alpha));
      }`,
    },
    {
      attributes: ['position'],
      uniforms: ['view', 'projection', 'clock', 'station', 'burst', 'stroke', 'tangent', 'darkness', 'whiteLight'],
      needAlphaBlending: true,
    },
  );
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  mesh.material = material;
  return { mesh, draw, material };
}

function pulse(t: number, centre: number, width: number) {
  return smooth(1 - Math.abs(t - centre) / width);
}

/** Fraction along the joint to its neighbour at which it crosses the
 * local wave plane. A tangent graze must not extend past either joint. */
export function waterline(a: Vec3, b: Vec3, height: number, normal: Vec3): number | undefined {
  const rise = (b.x - a.x) * normal.x + (b.y - a.y) * normal.y + (b.z - a.z) * normal.z;
  if (Math.abs(rise) < 0.001) return undefined;
  const u = ((height - a.y) * normal.y) / rise;
  return u >= 0 && u <= 1 ? u : undefined;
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
  const sites = battle ? MARK + RIPPLES : LIFT;
  const { mesh, draw, material } = createPool(scene, sites);
  const station = new Array<number>(sites * 4).fill(0);
  const burst = new Array<number>(sites * 4).fill(0);
  const tangent = new Array<number>(CONTACTS * 2).fill(0);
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
  /** On a hit the arm crushes the water between itself and the planking. One
   * curtain leaps up the ship's side and over the rail, the rest along it. */
  function strikeHull(i: number, t: number, { aim, anchor }: Stage, origin: Vec2) {
    const age = t - IMPACT_SEC - 0.035 * Math.abs(i - 3);
    if (age < 0 || age > 3.42) return;
    const h = aim.ship.headingRad;
    const fx = Math.sin(h),
      fz = Math.cos(h);
    const side = (anchor.x - aim.contact.x) * fz - (anchor.z - aim.contact.z) * fx < 0 ? -1 : 1;
    const along = (i - 3) * 1.35;
    const out = 0.75 + 0.3 * Math.abs(i - 3);
    stroke[4 * i] = fx * 1.5;
    stroke[4 * i + 1] = fz * 1.5;
    stroke[4 * i + 2] = IMPACT_SEC + 0.035 * Math.abs(i - 3);
    stroke[4 * i + 3] = 1.12 - 0.14 * Math.abs(i - 3);
    stamp(
      i + SLAP,
      aim.contact.x - origin.x + fx * along + side * fz * out,
      aim.contact.z - origin.z + fz * along - side * fx * out,
      2.4 + age * 1.7,
      (1 - pulse(age, 3.42, 2.84)) * 0.95,
      0.4 + 0.6 * pulse(age, 0.4, 0.8),
    );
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
      stage?: Stage,
      origin: Vec2 = { x: 0, z: 0 },
    ) {
      count = 0;
      time = ctx.timeSec;
      burst.fill(0);
      const calm = !!ctx.reducedMotion;
      const fallen = stage?.beaten === undefined ? 0 : pulse(stage.beaten, TOPPLE_SEC + 0.35, 1.1);
      const surge = calm ? 0 : pulse(t, 3.14, 1.65) + pulse(t, 24.48, 1.63) + fallen;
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
        const x = centreX + ring * Math.sin(angle),
          z = centreZ + ring * Math.cos(angle);
        // The collar slops up the side that the swell is climbing.
        const slop = stage && !calm ? clamp(waves.sample(x, z, time).height, -0.6, 1) * (1 - settle) : 0;
        stamp(
          j,
          x,
          z,
          3.7 + 2.34 * surge + spread * 1.1 + 0.5 * slop,
          force * (1 + 0.22 * slop),
          strength * (1 + 0.8 * slop),
        );
      }
      if (pull && !calm) {
        // The hull drags broadside against the hook. Water piles along the
        // planking on either side of the coil, and spills as she heels.
        const out = Math.max(0.01, Math.hypot(pull.dx, pull.dz));
        const nx = pull.dx / out,
          nz = pull.dz / out;
        for (let i = 0; i < TRAIL; i++) {
          const along = (i - (TRAIL - 1) / 2) * 2.3;
          const crest = pull.age + pull.released - Math.abs(along) * 0.05;
          const rush = pulse(crest, 0.32, 0.38) + pulse(crest, 0.95, 0.5) + pulse(crest, 3.3, 0.8);
          const off = 0.9 + 0.5 * rush;
          const froth = pull.froth * clamp(crest / 0.24, 0, 1);
          stamp(
            CREST + i,
            pull.x + nx * off - nz * along,
            pull.z + nz * off + nx * along,
            2.5 + 0.8 * rush,
            froth * (0.62 + 0.38 * rush),
            froth * (0.16 + 0.5 * rush),
          );
        }
      }
      // Between blows the current draws a slick of broken water away from the
      // body. The same sites trace the gunwale during a hold.
      const lee = stage && !pull && !calm ? smooth((t - 4) / 2.5) * (1 - smooth((t - 15) / 1.6)) : 0;
      for (let i = 0; i < TRAIL && lee > 0; i++) {
        const far = 6.5 + 3.1 * i;
        const side = (i % 2 ? 1 : -1) * (1.2 + 0.35 * i);
        const x = head.x - 0.91 * far - 0.42 * side,
          z = head.z + 0.42 * far - 0.91 * side;
        // It breaks as each swell lifts it and thins in the trough.
        const lift = clamp(0.62 + 0.5 * waves.sample(x, z, time).height, 0.25, 1);
        stamp(CREST + i, x, z, 3.4 + 0.42 * i, lee * lift * (0.85 - 0.1 * i), 0.03);
      }
      const threat = stage?.threat;
      if (threat) {
        // The committed water shivers and breaks all around its rim. Only the
        // near arc of the great diving ring fits the view.
        const cx = threat.x - origin.x,
          cz = threat.z - origin.z;
        const ship = stage.aim.ship.pos;
        const facing = Math.atan2(ship.x - threat.x, ship.z - threat.z);
        const wide = threat.radiusM > 40;
        const arc = wide ? Math.min(2 * Math.PI, 118 / threat.radiusM) : 2 * Math.PI;
        const swell = calm ? 0.55 : clamp(1 - threat.left / threat.warningSec, 0, 1);
        const shown = smooth(threat.age / 0.8) * smooth(1 + threat.left / 0.7);
        const beat = calm ? 0.8 : 0.78 + 0.22 * Math.sin(threat.age * (3 + 4 * swell));
        const count = RIPPLES - 1;
        for (let i = 0; i < RIPPLES; i++) {
          const centre = i === count;
          if (centre && wide) break;
          const angle = facing + arc * (wide ? i / (count - 1) - 0.5 : i / count);
          const r = centre ? 0 : threat.radiusM - (i % 2 ? 0.9 : 0);
          stamp(
            MARK + i,
            cx + r * Math.sin(angle),
            cz + r * Math.cos(angle),
            centre ? 4 + 3 * swell : (wide ? 5.2 : (threat.radiusM * Math.PI) / count + 0.6) + 0.7 * swell,
            shown * beat * (centre ? 0.3 + 0.35 * swell : 0.5 + 0.42 * swell),
            0.03,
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
          let k = half ? middle : 2;
          for (let j = k + 1; j < end; j++) {
            if (Math.abs(arm[j]!.getAbsolutePosition().y) < Math.abs(arm[k]!.getAbsolutePosition().y)) k = j;
          }
          const node = arm[k]!;
          const probe = node.getAbsolutePosition();
          if (Math.abs(probe.y) > 4) continue;
          const a = arm[k - 1]!.getAbsolutePosition();
          const b = (arm[k + 1] ?? node).getAbsolutePosition();
          const contact = 2 * i + half;
          const length = Math.max(0.001, Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
          tangent[2 * contact] = (b.x - a.x) / length;
          tangent[2 * contact + 1] = (b.z - a.z) / length;
          // Slide the seam to the waterline between joints. If neither
          // neighbour crosses it, keep the graze at the nearest joint.
          const { height, normal } = waves.sample(probe.x, probe.z, time);
          const earlier = waterline(probe, a, height, normal);
          const other = earlier === undefined ? b : a;
          const u = earlier ?? waterline(probe, b, height, normal) ?? 0;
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
          stamp(
            RING + contact,
            probe.x + (other.x - probe.x) * u,
            probe.z + (other.z - probe.z) * u,
            (half ? 2.1 : 3.9) * (1 + 0.61 * local),
            (half ? 0.54 : 0.77) + local,
            local,
            probe.y + (other.y - probe.y) * u,
          );
        }
      }
      // The water thrown up by the slap stays at the impact points even after the arm lifts.
      const struck = stage?.aim.struck;
      const turn = stage && !struck ? strikeTurn(stage) : 0;
      const c = Math.cos(root.rotation.y + turn),
        s = Math.sin(root.rotation.y + turn);
      const spot = stage && landing(stage);
      const base = falling[0]!;
      for (let i = 0; slap && i < falling.length; i++) {
        const p = falling[i]!;
        if (struck) {
          strikeHull(i, t, stage, origin);
          continue;
        }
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
          root.position.x + (spot ? spot.x + (p.x - base.x) * c + (p.z - base.z) * s : p.x * c + p.z * s),
          root.position.z + (spot ? spot.z + (p.z - base.z) * c - (p.x - base.x) * s : p.z * c - p.x * s),
          2.75 + age * 2.1,
          attack * 0.89,
          0.32 + 0.59 * pulse(age, 0.47, 0.86),
        );
      }
      // The wrist can lift while spray from the original impact is still
      // falling. Both sheets stay at their own water crossings.
      const cw = Math.cos(root.rotation.y),
        sw = Math.sin(root.rotation.y);
      if (wake && !calm)
        for (let i = 0; i < wake.crossings.length; i++) {
          const p = wake.crossings[i]!;
          const age = wake.clock - p.time;
          if (age < 0 || age > 2.35) continue;
          const k = 4 * (WRIST.length + i);
          const scale = 2.5 / Math.max(2.5, Math.hypot(p.dx, p.dz));
          const dx = p.dx * scale,
            dz = p.dz * scale;
          stroke[k] = dx * cw + dz * sw;
          stroke[k + 1] = dz * cw - dx * sw;
          stroke[k + 2] = t - age;
          stroke[k + 3] = clamp(p.speed / 27, 0, 1);
          const weight = clamp(p.speed / 13, 0, 1) * clamp(age / 0.13, 0, 1) * (1 - pulse(age, 2.35, 1.94));
          stamp(
            LIFT + i,
            p.x * cw + p.z * sw + root.position.x,
            p.z * cw - p.x * sw + root.position.z,
            2.25 + 1.8 * age,
            0.87 * weight,
            0.42 + 0.39 * pulse(age, 0.46, 0.72),
          );
        }
      mesh.setEnabled(count > 0);
      if (!count) return;
      draw.indexCount = (calm ? sites : sites * STROKES[quality]) * 6;
      material
        .setArray4('station', station)
        .setArray4('burst', burst)
        .setArray4('stroke', stroke)
        .setArray2('tangent', tangent)
        .setFloat('clock', t)
        .setFloat('darkness', ctx.lampLevel ?? 0)
        .setVector3('whiteLight', ctx.whiteLight!);
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
