import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset, WaveSampler } from '@aos/contracts';

const frequency = 10;
const slots = 18;
const quads = { low: 3, medium: 9, high: 15 };

function contact() {
  return { time: -Infinity, x: 0, y: 0, z: 0, force: 0, dx: 0, dz: 1 };
}

/** A blade leaves water behind at fixed simulation intervals, even when the hull turns. */
export class BladeTrail {
  readonly marks = Array.from({ length: slots }, contact);
  private readonly previous = contact();

  clear() {
    this.previous.time = -Infinity;
    for (const mark of this.marks) mark.time = -Infinity;
  }

  trace(time: number, x: number, y: number, z: number, force: number) {
    const p = this.previous;
    const dt = time - p.time;
    if (dt === 0 && p.x === x && p.z === z) return;
    if (dt <= 0 || dt > 0.35 || Math.hypot(x - p.x, z - p.z) > 0.8 + dt * 30) this.clear();
    const tick = Math.floor(time * frequency);
    const start = p.time === -Infinity ? tick : Math.floor(p.time * frequency) + 1;
    for (let i = start; i <= tick; i++) {
      const t = i / frequency;
      const u = p.time === -Infinity ? 1 : (t - p.time) / dt;
      const mark = this.marks[i % slots]!;
      mark.time = t;
      mark.x = p.x + (x - p.x) * u;
      mark.y = p.y + (y - p.y) * u;
      mark.z = p.z + (z - p.z) * u;
      // Freeze the wake axis from successive 10 Hz blade positions. Old
      // eddies should not rotate when the ship turns or the blade recovers.
      const last = this.marks[(i + slots - 1) % slots]!;
      const dx = mark.x - last.x,
        dz = mark.z - last.z;
      const travel = Math.hypot(dx, dz);
      const moving = last.time !== -Infinity && travel > 0.01;
      mark.dx = moving ? dx / travel : 0;
      mark.dz = moving ? dz / travel : 1;
      mark.force = p.force + (force - p.force) * u;
    }
    p.time = time;
    p.x = x;
    p.y = y;
    p.z = z;
    p.force = force;
  }
}

export function createSweepWash(scene: Scene, waves: WaveSampler, trails: BladeTrail[]) {
  const count = slots * trails.length;
  const mesh = new Mesh('Sweep eddies and spray', scene);
  const data = new VertexData();
  const positions = [],
    indices = [];
  for (let i = 0; i < count * quads.high; i++) {
    positions.push(-1, -1, i, 1, -1, i, 1, 1, i, -1, 1, i);
    const j = i * 4;
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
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
      uniform vec4 surface[${count}], impact[${count}];
      uniform vec2 axis[${count}];
      varying vec2 uv;
      varying float opacity,seed,age,kind;
      float random(float n){return fract(sin(n*72.23)*8236.7);}
      void main(){
        float id=position.z;
        int site=int(mod(id,${count}.));
        vec4 mark=surface[site], hit=impact[site];
        age=mark.w;
        kind=floor(id/${count}.);
        uv=position.xy;
        seed=random(id+17.);
        opacity=hit.w;
        if(opacity<.01 || (kind>0. && age>.78)){
          gl_Position=vec4(2.,2.,2.,1.);return;
        }
        vec3 p=mark.xyz;
        if(kind<.5){
          vec2 along=axis[site], across=vec2(along.y,-along.x);
          vec2 offset=along*(uv.x*(1.12+.96*age)+.27*age)+across*uv.y*(.46+.47*age);
          p.xz+=offset;
          p.y+=.045+dot(hit.xy,offset);
          opacity*=1.-smoothstep(.05,1.8,age);
          gl_Position=projection*view*vec4(p,1.);
        }else{
          float a=6.283185*random(id+42.);
          vec2 spread=vec2(cos(a),sin(a));
          float speed=(1.15+2.35*seed)*(.62+.45*hit.w);
          vec2 spray=spread*(.45+1.6*random(id+4.));
          p.xz+=spread*.10+spray*age;
          p.y=hit.z+.03+age*(speed-4.905*age);
          vec4 eye=view*vec4(p,1.);
          vec2 v=(mat3(view)*vec3(spray.x,speed-9.81*age,spray.y)).xy;
          float cloud=1.-step(2.5,kind);
          float size=mix(.017+.029*seed,.21+age*.29,cloud);
          eye.xy+=size*(uv+(.22-.16*cloud)*dot(v,uv)*v/max(.1,length(v)));
          opacity*=1.-smoothstep(.06,speed*.204,age);
          gl_Position=projection*eye;
        }
      }`,
      fragmentSource: `precision highp float;
      varying vec2 uv;
      varying float opacity,seed,age,kind;
      uniform float darkness;
      float hash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),
                   mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),u.x),u.y);
      }
      void main(){
        vec3 foam=mix(vec3(.92,.97,.97),vec3(.36,.51,.63),darkness);
        float alpha=opacity;
        if(kind<.5){
          vec2 p=uv+vec2(-uv.y,uv.x)*age*.45*(1.-length(uv));
          float coarse=noise(6.*p+seed*55.);
          float lace=noise(14.*p+coarse*2.);
          float r=length(uv)+.32*(coarse-.5)+.10*(lace-.5);
          float rim=1.-smoothstep(.012,.115,abs(r-.52-.27*smoothstep(0.,1.6,age)));
          float froth=(1.-smoothstep(.16,.76,r))*smoothstep(.40,.81,.62*lace+.38*coarse);
          float filaments=smoothstep(.35,.76,.58*lace+.42*coarse);
          alpha*=(.34*rim*filaments+.44*froth+.055*(1.-smoothstep(.18,.79,r)))*(1.-smoothstep(.85,1.,length(uv)));
          foam*=.52+.34*filaments+.14*rim;
        }else{
          alpha*=.61*max(0.,1.-dot(uv,uv));
          if(kind<2.5)alpha*=.78*noise(uv*5.+seed*21.);
        }
        gl_FragColor=vec4(foam,alpha);
      }`,
    },
    {
      attributes: ['position'],
      uniforms: ['view', 'projection', 'surface', 'impact', 'axis', 'darkness'],
      needAlphaBlending: true,
    },
  );
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  mesh.material = material;
  const surface = new Array<number>(count * 4).fill(0),
    axis = new Array<number>(count * 2).fill(0),
    impact = new Array<number>(count * 4).fill(0);
  return {
    clear() {
      mesh.setEnabled(false);
      for (const trail of trails) trail.clear();
    },
    update(time: number, quality: QualityPreset, darkness: number) {
      let visible = false,
        i = 0;
      for (const trail of trails)
        for (const mark of trail.marks) {
          const age = time - mark.time;
          impact[i + 3] = 0;
          if (age >= 0 && age < slots / frequency && mark.force > 0.01) {
            const { height, normal } = waves.sample(mark.x, mark.z, time);
            axis[i / 2] = mark.dx;
            axis[i / 2 + 1] = mark.dz;
            surface[i] = mark.x;
            surface[i + 1] = height;
            surface[i + 2] = mark.z;
            surface[i + 3] = age;
            impact[i] = -normal.x / normal.y;
            impact[i + 1] = -normal.z / normal.y;
            impact[i + 2] = mark.y;
            impact[i + 3] = mark.force;
            visible = true;
          }
          i += 4;
        }
      mesh.setEnabled(visible);
      if (!visible) return;
      draw.indexCount = count * quads[quality] * 6;
      material
        .setArray4('surface', surface)
        .setArray4('impact', impact)
        .setArray2('axis', axis)
        .setFloat('darkness', darkness);
    },
    dispose() {
      mesh.dispose();
      material.dispose();
    },
  };
}
