import type { Skeleton } from '@babylonjs/core/Bones/skeleton';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Vector2, Vector3, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type QualityPreset } from '@aos/contracts';
import { CYCLE_SEC, IMPACT_SEC } from './choreography';
import { MAX_SHEDS, WATER_HZ as FPS, type Recovery } from './recovery';
import type { Stage } from './action';
import { footing } from './reach';

// Sample once at load, in the lair's frame. When water leaves the skin it
// inherits some of the limb velocity, then moves under gravity independently.
// Birth times make this identical across a seek, a pause and a normal frame.
const LIFE = 3;
const drops = 12;

function releaseSites(skeleton: Skeleton, seek: (time: number) => void) {
  const links = new Map(skeleton.bones.map((b) => [b.name, b.getTransformNode()!]));
  const limbs = ['Palp', 'Hunter', 'Guard', 'Crest'].flatMap((name) =>
    ['L', 'R'].map((side) => {
      const segments = [...links].filter(([key]) => key.startsWith(name + '.' + side + '.'));
      segments.sort(([a], [b]) => a.localeCompare(b));
      return segments.map(([, link]) => link);
    }),
  );
  const heights = new Map(limbs.flat().map((n) => [n, new Float32Array(CYCLE_SEC * FPS)]));
  const hood = links.get('Mantle')!;
  const probes = limbs.flatMap((arm) =>
    arm
      .filter((_, i) => i >= 3 && (i % 4 === 3 || i === arm.length - 1))
      .map((node, i) => ({
        node,
        previous: arm.slice(Math.max(0, arm.indexOf(node) - 3), arm.indexOf(node) + 1),
        radius: 1.55 - i * 0.26,
      })),
  );
  probes.push({ node: hood, previous: [hood], radius: 5.2 });
  const spans: number[] = [];
  const sites: number[] = [];
  const last = probes.map(() => ({ x: 0, y: 0, z: 0, wet: -10 }));
  const starts: number[] = [];
  for (let i = 0; i < CYCLE_SEC * FPS; i++) {
    const t = i / FPS;
    starts.push(sites.length / 8);
    if (t < 1 || t > 26) continue;
    seek(t);
    // Computing only the tips also refreshes the world pose of their parents.
    for (const arm of limbs) arm.at(-1)!.computeWorldMatrix(true);
    hood.computeWorldMatrix(true);
    for (const [node, track] of heights) track[i] = node.getAbsolutePosition().y;
    for (let k = 0; k < probes.length; k++) {
      const { node, previous, radius } = probes[k]!;
      const { x, y, z } = node.getAbsolutePosition();
      const p = last[k]!;
      if (y < radius * 0.54) p.wet = t;
      const age = t - p.wet;
      const vx = (x - p.x) * FPS,
        vy = (y - p.y) * FPS,
        vz = (z - p.z) * FPS;
      if (age <= 1.62 && y > radius * 0.55 && vy > -0.9 && y < 20 && i > FPS) {
        const scale = Math.min(0.57, 5.3 / Math.max(0.01, Math.hypot(vx, vy, vz)));
        const water = clamp((1.68 - age) / 1.4, 0, 1);
        // A negative radius marks the recording of the striking arm. The
        // live arm replaces these drops once it is led to the ship.
        const r = node.name.startsWith('Hunter.L.') ? -radius : radius;
        sites.push(x, y, z, t, vx * scale, vy * scale, vz * scale, r * (0.43 + 0.57 * water));
        // Retain the bends between release probes. Scatter individual drops
        // along actual links, instead of pouring one column from every joint.
        for (let j = 0; j < 4; j++) {
          const at = previous[Math.min(j, previous.length - 1)]!.getAbsolutePosition();
          spans.push(at.x, at.y, at.z);
        }
      }
      p.x = x;
      p.y = y;
      p.z = z;
    }
  }
  starts.push(sites.length / 8);
  function verticalSpeed(node: TransformNode, t: number) {
    const f = t * FPS,
      i = Math.floor(f),
      track = heights.get(node);
    if (!track || i < 10 || i >= 26 * FPS - 1) return 0;
    const before = track[i]! - track[i - 1]!,
      after = track[i + 1]! - track[i]!;
    return Math.abs(before + (after - before) * (f - i)) * FPS;
  }
  return { sites, starts, spans, verticalSpeed };
}

export function runoffOpacity(stage: Stage | undefined, t: number) {
  if (!stage) return 1;
  // The dive and a pre-empted grab bypass the throw. Keep the join to
  // the authored dive soft for drops already in the air at that point.
  if (stage.exitFrom !== undefined) return clamp(stage.exitAge / 1.55, 0, 1);
  const interrupted = stage.kind === 'dive' ? 12 : stage.releasedAt;
  if (interrupted === undefined || interrupted >= IMPACT_SEC) return 1;
  return clamp(Math.max(1 - (t - interrupted) / 0.42, (t - 21.5) / 0.94), 0, 1);
}

/** The recorded arm is followed until this second of the take. */
function recorded(s: Stage | undefined) {
  if (!s) return CYCLE_SEC;
  if (s.holdUntil !== undefined || s.aim.struck) return s.kind === 'grab' ? 12 : 14;
  return s.kind === 'grab' ? 12 : CYCLE_SEC;
}

export function createRunoff(scene: Scene, skeleton: Skeleton, seek: (t: number) => void, battle: boolean) {
  const { sites, starts, spans, verticalSpeed } = releaseSites(skeleton, seek);
  const baked = sites.length / 8;
  const count = (baked + (battle ? MAX_SHEDS : 0)) * drops;
  const mesh = new Mesh('Water falling from the Kraken', scene);
  const vertex = new VertexData();
  const xyz = new Float32Array(count * 12);
  const from = new Float32Array(count * 16);
  const launch = new Float32Array(count * 16);
  const indices = count * 4 > 65535 ? new Uint32Array(count * 6) : new Uint16Array(count * 6);
  for (let i = 0; i < count; i++) {
    const j = i * 4;
    xyz.set([-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i], i * 12);
    indices.set([j, j + 1, j + 2, j, j + 2, j + 3], i * 6);
  }
  function encode(sites: number[], spans: number[], first: number, offset: number) {
    for (let i = first * drops; i < (sites.length / 8) * drops; i++) {
      const j = (offset * drops + i) * 4;
      const k = Math.floor(i / drops) * 8;
      const along = 3 * (((i + 1) * 0.61803398875) % 1);
      const segment = Math.floor(along);
      const start = Math.floor(i / drops) * 12 + 3 * segment;
      for (let c = 0; c < 16; c++) {
        const component = c % 4;
        const a = spans[start + component]!,
          b = spans[start + 3 + component]!;
        from[j * 4 + c] = component === 3 ? sites[k + 3]! : a + (b - a) * (along - segment);
        launch[j * 4 + c] = sites[k + (c % 4) + 4]!;
      }
    }
  }
  encode(sites, spans, 0, 0);
  vertex.positions = xyz;
  vertex.indices = indices;
  vertex.applyToMesh(mesh);
  mesh.setVerticesData('releaseAt', from, battle, 4);
  mesh.setVerticesData('launch', launch, battle, 4);
  mesh.isPickable = false;
  mesh.alwaysSelectAsActiveMesh = true;
  const draw = mesh.subMeshes[0]!;
  draw.setBoundingInfo(mesh.getBoundingInfo());
  const material = new ShaderMaterial(
    mesh.name,
    scene,
    {
      vertexSource: `precision highp float;
    attribute vec3 position;
    attribute vec4 releaseAt,launch;
    uniform mat4 view,projection;
    uniform vec4 anchor;
    uniform vec2 bearing;
    uniform vec3 recovery;
    uniform vec4 thrown;
    uniform vec3 when;
    uniform float density;
    varying vec2 uv;
    varying float seed,strength,age;
    float rand(float x){
      x=fract(x*.1031);x*=x+33.33;return fract(x*(x+x));
    }
    void main(){
      float i=position.z;
      seed=rand(i+11.);
      float lag=rand(i+3.)/${FPS}.;
      bool live=i>=${baked * drops}.;
      age=(live?recovery.z:anchor.w)-releaseAt.w-lag;
      if(age<0. || seed>density || (launch.w<0. && releaseAt.w>recovery.x)){
        gl_Position=vec4(2.,2.,2.,1.);return;
      }
      uv=position.xy;
      float radius=abs(launch.w);
      float angle=6.28318*(rand(i+8.)+.7*releaseAt.w);
      vec2 side=vec2(sin(angle),cos(angle));
      mat2 yaw=mat2(bearing.x,-bearing.y,bearing.y,bearing.x);
      vec3 p=anchor.xyz;
      if(!live && when.x>0.){
        // The body was turned and thrown forward when it shed this water.
        // The live arm records its own path.
        float b=releaseAt.w;
        float strike=smoothstep(14.9,17.1,b)*(1.-smoothstep(when.y+.5,when.y+3.1,b));
        float watch=smoothstep(3.2,6.2,b)*(1.-smoothstep(22.4,24.1,b));
        float turn=mix(when.z*watch,thrown.w,strike);
        float c=cos(turn),s=sin(turn);
        yaw=yaw*mat2(c,-s,s,c);
        p.xz+=thrown.xy*smoothstep(16.05,17.43,b)*(1.-smoothstep(when.y,when.y+2.5,b));
      }
      p.xz+=yaw*releaseAt.xz;
      p.y+=releaseAt.y;
      p.xz+=side*radius*(.53+.66*rand(i+7.));
      p.y-=radius*(.26+.69*rand(i+13.));
      vec3 speed=launch.xyz*mix(.56,1.3,seed);
      speed.xz=yaw*speed.xz+side*(.35+1.7*rand(i+2.));
      p+=speed*lag;
      speed.y-=.7+rand(i+23.)*2.;
      p+=speed*age;
      p.y-=4.905*age*age;
      if(p.y<-.65){
        gl_Position=vec4(2.,2.,2.,1.);return;
      }
      vec4 eye=view*vec4(p,1.);
      speed.y-=9.81*age;
      vec2 axis=(mat3(view)*speed).xy;
      float len=length(axis);
      vec2 d=len>.03?axis/len:vec2(0.,1.);
      float ribbon=(.045+.135*radius)*(.55+rand(i+6.));
      float thinning=1.-.69*smoothstep(.03,1.04,age);
      float streak=min(.82,len*.055)*mix(1.,.32,smoothstep(.08,.64,age+seed*.18));
      eye.xy+=d*uv.y*(ribbon+streak)+vec2(d.y,-d.x)*uv.x*ribbon*thinning;
      strength=smoothstep(0.,.078,age)*(1.-smoothstep(1.3,2.88,age))*smoothstep(-.4,.65,p.y);
      strength*=.4+.34*rand(i+9.);
      if(!live)strength*=recovery.y;
      gl_Position=projection*eye;
    }`,
      fragmentSource: `precision highp float;
    varying vec2 uv;
    varying float seed,strength,age;
    uniform vec3 whiteLight;
    void main(){
      float split=sin(uv.y*11.+seed*40.+age*12.);
      float edge=abs(uv.x+.14*split);
      float a=strength*(1.-smoothstep(.06,.98,edge+uv.y*uv.y))*(.77+.23*split);
      gl_FragColor=vec4(whiteLight,a);
    }`,
    },
    {
      attributes: ['position', 'releaseAt', 'launch'],
      uniforms: ['view', 'projection', 'anchor', 'bearing', 'density', 'whiteLight', 'recovery', 'thrown', 'when'],
      needAlphaBlending: true,
    },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  mesh.material = material;
  mesh.setEnabled(false);
  const anchor = Vector4.Zero(),
    recovery = Vector3.Zero(),
    thrown = Vector4.Zero(),
    when = Vector3.Zero(),
    bearing = Vector2.Zero();
  let uploaded = 0,
    revision = -1;
  return {
    mesh,
    verticalSpeed,
    update(
      root: TransformNode,
      t: number,
      quality: QualityPreset,
      calm: boolean,
      whiteLight: Vector3,
      stage: Stage | undefined,
      wake: Recovery,
    ) {
      const first = starts[Math.max(0, Math.floor((t - LIFE) * FPS))]!;
      const last = starts[Math.min(starts.length - 1, Math.floor(t * FPS) + 1)]!;
      const live = wake ? wake.sites.length / 8 : 0;
      const opacity = runoffOpacity(stage, t);
      const show = !calm && quality !== 'low' && (live > 0 || (last > first && opacity > 0));
      mesh.setEnabled(show);
      if (!show) return;
      // The short tail of the same mesh carries the real wrist path. Only
      // newly sampled births need uploading, at most eight times a second.
      if (wake && live > 0) {
        if (revision !== wake.revision) {
          revision = wake.revision;
          uploaded = 0;
        }
        if (live > uploaded) {
          encode(wake.sites, wake.spans, uploaded, baked);
          const begin = (baked + uploaded) * drops * 16;
          const end = (baked + live) * drops * 16;
          // Keep the full CPU copies available for WebGL context restore.
          const engine = scene.getEngine();
          const offset = begin * Float32Array.BYTES_PER_ELEMENT;
          engine.updateDynamicVertexBuffer(
            mesh.getVertexBuffer('releaseAt')!.getBuffer()!,
            from.subarray(begin, end),
            offset,
          );
          engine.updateDynamicVertexBuffer(
            mesh.getVertexBuffer('launch')!.getBuffer()!,
            launch.subarray(begin, end),
            offset,
          );
          uploaded = live;
        }
      }
      draw.indexStart = first * drops * 6;
      draw.indexCount = ((live ? baked + live : last) - first) * drops * 6;
      const p = root.position;
      const step = stage && footing(stage);
      material
        .setVector4('anchor', anchor.set(p.x, p.y, p.z, t))
        .setVector3('recovery', recovery.set(recorded(stage), opacity, wake?.clock ?? 0))
        .setVector4('thrown', step ? thrown.set(step.peakX, step.peakZ, 0, step.turn) : thrown.setAll(0))
        .setVector3('when', step ? when.set(1, step.back, step.gaze) : when.setAll(0))
        .setVector2('bearing', bearing.set(Math.cos(root.rotation.y), Math.sin(root.rotation.y)))
        .setFloat('density', quality === 'high' ? 1 : 0.58)
        .setVector3('whiteLight', whiteLight);
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
