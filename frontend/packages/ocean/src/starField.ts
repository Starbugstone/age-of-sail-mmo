import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { Constants } from '@babylonjs/core/Engines/constants';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';
import catalogue from '@shared/data/ocean/stars.json';

const RAD = Math.PI / 180;
/** Faint stars scattered between the known ones. */
const FAINT = 1100;

/** Unit vector to a place on the celestial sphere: x to the equinox, z to the pole. */
export function celestial(raHours: number, decDeg: number): [number, number, number] {
  const a = raHours * 15 * RAD,
    d = decDeg * RAD;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

/** Rows that turn a celestial vector to east, up and north at a place and time. */
export class Firmament {
  readonly east = new Vector3();
  readonly up = new Vector3();
  readonly north = new Vector3();

  turn(utcSec: number, latDeg: number, lonDeg: number): void {
    const days = utcSec / 86400 - 10957.5;
    const sidereal = ((280.46061837 + 360.98564736629 * days + lonDeg) % 360) * RAD;
    const c = Math.cos(sidereal),
      s = Math.sin(sidereal),
      sl = Math.sin(latDeg * RAD),
      cl = Math.cos(latDeg * RAD);
    this.east.set(-s, c, 0);
    this.up.set(c * cl, s * cl, sl);
    this.north.set(-c * sl, -s * sl, cl);
  }
  look([x, y, z]: readonly [number, number, number], out: Vector3): Vector3 {
    const { east, up, north } = this;
    return out.set(
      east.x * x + east.y * y + east.z * z,
      up.x * x + up.y * y + up.z * z,
      north.x * x + north.y * y + north.z * z,
    );
  }
}

export const galaxyPole = celestial(12.8573, 27.128);
export const galaxyHeart = celestial(17.7603, -28.936);

function stars(): number[][] {
  const rows = catalogue.stars.map((row) => [...row]);
  let seed = 20261223;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  while (rows.length < catalogue.stars.length + FAINT) {
    const ra = random() * 24,
      dec = Math.asin(2 * random() - 1) / RAD;
    const v = celestial(ra, dec);
    const across = v[0] * galaxyPole[0] + v[1] * galaxyPole[1] + v[2] * galaxyPole[2];
    if (dec < -58 || random() > 0.34 + 0.66 * Math.exp(-across * across * 14)) continue;
    rows.push([ra, dec, 3.4 + 2.5 * Math.sqrt(random()), 1.5 * random() * random()]);
  }
  return rows;
}

/** The night sky's stars in one draw, turned by the clock. A cloud in front of a star hides it. */
export function createStarField(scene: Scene, skyGLSL: string, uniforms: string[], samplers: string[]) {
  const mesh = new Mesh('stars', scene);
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [];
  for (const [ra, dec, magnitude, tint] of stars()) {
    const base = positions.length / 3;
    const [x, y, z] = celestial(ra!, dec!);
    for (const [u, v] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      positions.push(x, y, z);
      normals.push(u! + 4 * v!, magnitude!, tint!);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const data = new VertexData();
  data.positions = positions;
  data.normals = normals;
  data.indices = indices;
  data.applyToMesh(mesh);
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  mesh.infiniteDistance = true;
  const material = new ShaderMaterial(
    'stars',
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position,normal;
      uniform mat4 worldViewProjection;
      uniform vec3 starEast,starUp,starNorth;
      uniform vec2 pixel;
      uniform float twinkle;
      ${skyGLSL}
      varying vec2 at; varying vec3 light;
      void main(){
        vec3 d=vec3(dot(starEast,position),dot(starUp,position),dot(starNorth,position));
        gl_Position=vec4(2.,2.,2.,1.);
        light=vec3(0.);at=vec2(0.);
        float seen=smoothstep(.0,.20,d.y);
        if(seen<=0.) return;
        vec4 cloud=textureLod(skyTo,panorama(deckPoint(d)+skyShift.zw),0.);
        seen*=1.-smoothstep(.06,.55,cloud.r);
        seen*=1.-.8*skyMood.y*exp(-9.*(1.-max(0.,dot(d,moonDir))));
        float flux=pow(10.,-.4*(normal.y-1.));
        float size=1.75+1.35*pow(flux,.33);
        float glitter=1.-twinkle*(.30-.22*d.y)*(.5+.5*sin(skyMood.z*(3.+3.*fract(normal.y*17.))+position.x*431.));
        light=mix(vec3(.72,.83,1.12),vec3(1.15,.80,.52),clamp(normal.z*.62+.12,0.,1.))
             *clamp(.95*pow(flux,.36),.16,1.8)*seen*glitter*(1.-day)*(1.-day);
        float v=sign(normal.x),u=normal.x-4.*v;
        at=vec2(u,v);
        vec4 p=worldViewProjection*vec4(d*17000.,1.);
        gl_Position=p+vec4(at*size*pixel*p.w,0.,0.);
      }`,
      fragmentSource: `precision highp float;
      varying vec2 at; varying vec3 light;
      void main(){
        float r=dot(at,at);
        gl_FragColor=vec4(light*(exp(-5.5*r)*(1.-smoothstep(.7,1.,r))),1.);
      }`,
    },
    {
      attributes: ['position', 'normal'],
      uniforms: ['worldViewProjection', 'starEast', 'starUp', 'starNorth', 'pixel', 'twinkle', ...uniforms],
      samplers,
      needAlphaBlending: true,
    },
  );
  material.alphaMode = Constants.ALPHA_ADD;
  material.disableDepthWrite = true;
  material.backFaceCulling = false;
  mesh.material = material;
  mesh.setEnabled(false);
  return { mesh, material };
}
