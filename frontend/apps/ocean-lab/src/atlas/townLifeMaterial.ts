import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { EnvironmentSystem, QualityPreset, Vec2 } from '@aos/contracts';
import { coastalAir } from './coastalMaterial';
import type { GlowMesh, LifeMesh } from './townLife';

/** Moves the figures of `townLife.ts` in the vertex shader: one draw call for all that is
 * solid and one for all that glows or smokes, and nothing to do per figure on the CPU. */

/** What every port shares. The clock stands still under reduced motion. */
export interface Tide {
  timeSec: number;
  /** Where the captain is, in the scene: small craft give way. */
  readonly captain: Vec2;
}

const ellipse = `
  // Round a long ellipse, and the way it leads.
  vec4 roundTrip(vec4 path,float turn){
    vec2 across=normalize(vec2(-path.y,path.x));
    float c=cos(turn),s=sin(turn);
    return vec4(path.xy*c+across*path.z*s,normalize(across*path.z*c-path.xy*s));
  }
`;

const walk = `
  float role=floor(color.a*255.+.5), phase=lifeAnchor.w, now=townClock.x;
  vec3 stand=lifeAnchor.xyz;
  vec2 look=vec2(0.,1.);
  if(role<2.5){
    float turn=fract(now*lifePath.w+phase), go=abs(2.*turn-1.)*2.3-1.15;
    float reach=length(lifePath.xz);
    stand+=lifePath.xyz*clamp(go,-1.,1.);
    look=lifePath.xz/max(.01,reach)*(turn<.5?-1.:1.);
    float pace=abs(go)<1.?sin(go*reach*2.1+phase*40.):0.;
    if(role<1.5) positionUpdated.z+=pace*sign(position.x)*.42*max(0.,1.-position.y);
    positionUpdated.y+=.05*abs(pace);
  } else if(role<3.5){
    float a=6.2832*phase+.6*sin(now*.31+phase*50.);
    look=vec2(sin(a),cos(a));
  } else if(role<4.5){
    look=vec2(sin(lifePath.x),cos(lifePath.x));
    float heel=lifePath.y*sin(now*.83+phase*6.28), pitch=.35*lifePath.y*sin(now*.61+phase*17.);
    positionUpdated.xy+=vec2(position.y,-position.x)*heel;
    positionUpdated.y+=position.z*pitch+.09*sin(now*.7+phase*23.);
  } else if(role<6.5){
    vec4 trip=roundTrip(lifePath,now*lifePath.w+6.2832*phase);
    stand.xz+=trip.xy; look=trip.zw;
    if(role<5.5){
      float heel=.05*sin(now*.9+phase*31.);
      positionUpdated.xy+=vec2(position.y,-position.x)*heel;
      positionUpdated.y+=.08*sin(now*.8+phase*19.);
      vec2 off=stand.xz+townPlace.xz-townClock.yz;
      stand.xz+=normalize(off+vec2(.01))*max(0.,30.-length(off));
    } else {
      float beat=sin(now*(6.5+3.*phase)+phase*60.)*smoothstep(-.5,.4,sin(now*.7+phase*37.));
      positionUpdated.y+=abs(position.x)*(.16+.55*beat);
      stand.y+=2.2*sin(now*.23+phase*44.);
    }
  }
  positionUpdated=stand+vec3(positionUpdated.x*look.y+positionUpdated.z*look.x,positionUpdated.y,
    positionUpdated.z*look.y-positionUpdated.x*look.x);
  normalUpdated=vec3(normalUpdated.x*look.y+normalUpdated.z*look.x,normalUpdated.y,
    normalUpdated.z*look.y-normalUpdated.x*look.x);
`;

class Figures extends MaterialPluginBase {
  constructor(
    material: StandardMaterial,
    private readonly tide: Tide,
    private readonly place: TransformNode,
  ) {
    super(material, 'Town life', 291, { TOWN_LIFE: true }, true, true);
  }
  override getAttributes(names: string[]) {
    names.push('lifeAnchor', 'lifePath');
  }
  override getUniforms() {
    return {
      ubo: [
        { name: 'townClock', size: 4, type: 'vec4' },
        { name: 'townPlace', size: 3, type: 'vec3' },
      ],
      vertex: 'uniform vec4 townClock; uniform vec3 townPlace;',
    };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    const { timeSec, captain } = this.tide;
    buffer.updateFloat4('townClock', timeSec, captain.x, captain.z, 0);
    buffer.updateVector3('townPlace', this.place.position);
  }
  override getCustomCode(stage: string): Record<string, string> | null {
    return stage === 'vertex'
      ? {
          CUSTOM_VERTEX_DEFINITIONS: `attribute vec4 lifeAnchor,lifePath; ${ellipse}`,
          CUSTOM_VERTEX_UPDATE_POSITION: walk,
        }
      : null;
  }
}

const vertexSource = `precision highp float;
  attribute vec3 position; attribute vec2 corner; attribute vec4 shape,path;
  uniform mat4 viewProjection; uniform vec3 place,eye;
  // time, lamps, daylight and hour, then wind and fog
  uniform vec4 clock,air;
  varying vec2 at; varying float strength,kind; varying vec3 tint; varying float age;
  float hash(float n){ return fract(sin(n*127.1)*43758.5453); }
  ${ellipse}
  void main(){
    float size=shape.x, phase=shape.z, now=clock.x, night=clock.y;
    kind=shape.w; at=corner; strength=shape.y; age=0.;
    vec3 p=position+place;
    float seed=hash(phase*91.7+position.x*.013+position.z*.017);
    if(kind<.5 && path.w>0.) p.xz+=roundTrip(path,now*path.w+6.2832*phase).xy;
    vec3 toEye=eye-p; float range=length(toEye);
    vec3 right=normalize(vec3(toEye.z,0.,-toEye.x)), up=normalize(cross(toEye,right));
    float haze=exp(-pow(.55*air.z*range,2.));
    tint=vec3(1.,.66,.31);
    vec2 span=vec2(size);
    if(kind<.5){
      // Never smaller than a point of light, however far.
      float waver=1.+.06*sin(now*5.3+seed*40.)+.04*sin(now*11.9+seed*70.);
      // Nor larger on screen than from twenty paces: a captain walks right past these.
      span=vec2(waver*max(min(size*max(13.,.0135*range),.13*range),.0052*range));
      strength*=night*haze*max(0.,1.-pow(range/15000.,3.))*mix(.35,1.,smoothstep(2.,14.,range));
      p+=toEye*min(4.*min(1.,size*2.),range/3.)/range;
    } else if(kind<1.5){
      age=fract(now*.055/sqrt(max(1.,size*.4))+phase);
      vec3 drift=vec3(air.x,0.,air.y)*(2.2*age+3.8*age*age)+vec3(0.,3.6*age*(1.35-.6*age),0.);
      p+=size*(drift+.5*age*vec3(sin(seed*9.+age*5.),0.,cos(seed*7.+age*4.)));
      span=vec2(size*(.34+1.75*age));
      strength*=smoothstep(0.,.08,age)*pow(1.-age,1.4)*exp(-pow(range/12500.,6.));
      float day=clock.z;
      tint=mix(vec3(.055,.06,.085),vec3(.80,.79,.78),day)*mix(.82,1.12,seed)+night*vec3(.10,.05,.02)*(1.-age);
      if(size>60.) tint=mix(tint,vec3(.78,.80,.85)*(.12+.88*day),.35)+night*vec3(.55,.13,.03)*pow(1.-age,5.);
      // Soot of a fire lit on purpose.
      tint*=1.-.78*path.x*(1.-.45*age);
      at=mat2(cos(seed*6.+age),sin(seed*6.+age),-sin(seed*6.+age),cos(seed*6.+age))*corner;
    } else if(kind<2.5){
      right=vec3(1.,0.,0.); up=vec3(0.,0.,1.);
      strength*=night*smoothstep(1400.,500.,range)*(1.+.05*sin(now*5.3+seed*40.));
    } else if(kind<3.5){
      up=vec3(0.,1.,0.); span=vec2(size,size*.24);
      strength*=night*smoothstep(90.,420.,range)*(1.-smoothstep(5000.,14000.,range));
      tint=vec3(1.,.52,.22);
    } else if(kind<4.5){
      // The beam swings round once in sixteen seconds and is widest far from the lamp.
      float a=now*.3927+6.2832*phase; vec3 way=vec3(sin(a),.012,cos(a));
      right=way; up=normalize(cross(way,toEye));
      float t=corner.x*.5+.5;
      p+=way*size*t; span=vec2(0.,size*(.006+.045*t)); at=vec2(t,corner.y);
      // Seen end on the shaft would stand in the sky like a pillar.
      strength*=.6*night*night*haze*(1.-.85*pow(max(0.,dot(way,toEye/range)),4.));
      tint=vec3(1.,.84,.56);
    } else if(kind<5.5){
      float since=fract(now/31.+.31-phase)*31.; age=since/7.;
      p+=vec3(path.x,.16,path.y)*size*(1.5*(1.-exp(-since*2.4)))+vec3(air.x,.18,air.y)*size*age*2.4;
      span=vec2(size*(.12+.9*(1.-exp(-since*1.7))));
      strength*=now>0.?step(age,1.)*pow(max(0.,1.-age),1.3):0.;
      tint=mix(vec3(.12,.12,.15),vec3(.92,.90,.87),clock.z)+vec3(1.4,.8,.3)*exp(-since*9.);
    } else {
      // Rockets on the evening of a feast.
      float feast=smoothstep(20.6,20.9,clock.w)*(1.-smoothstep(23.2,23.5,clock.w));
      float t=fract(now/13.+floor(phase*5.+.01)*.2), since=t*13.; age=since/3.4;
      float burst=floor(now/13.+floor(phase*5.+.01)*.2);
      float z=2.*path.x-1.+.04*(hash(path.x*77.+burst)-.5), a=path.x*72.*2.39996;
      vec3 way=vec3(sqrt(max(0.,1.-z*z))*cos(a),z,sqrt(max(0.,1.-z*z))*sin(a));
      p+=way*path.z*(1.-exp(-since*1.9))-vec3(0.,1.7*since*since,0.);
      span=vec2(max(size,.0042*range))*(1.2-.5*age);
      strength*=feast*night*step(age,1.)*sqrt(max(0.,1.-age))*(.75+.25*sin(now*23.+path.x*90.));
      if(now<=0.) strength=0.;
      float hue=hash(burst*3.7+path.y);
      tint=hue<.4?vec3(1.,.76,.36):hue<.7?vec3(1.,.36,.26):vec3(.55,.9,.62);
    }
    if(strength<.004) { gl_Position=vec4(2.,2.,2.,1.); return; }
    if(kind<3.5 || kind>4.5) p+=right*corner.x*span.x+up*corner.y*span.y;
    else p+=up*corner.y*span.y;
    gl_Position=viewProjection*vec4(p,1.);
  }`;

const fragmentSource = `precision highp float;
  varying vec2 at; varying float strength,kind; varying vec3 tint; varying float age;
  void main(){
    float d=length(at), light=0.;
    if(kind<.5){ float f=max(0.,1.-d); light=1.25*exp(-d*d*150.)+.62*exp(-d*d*28.)*f+.17*f*f; }
    else if(kind<1.5 || (kind>4.5 && kind<5.5)){
      vec2 fold=sin(at*5.3+sin(at.yx*3.7+age*5.)*1.3);
      float a=strength*smoothstep(1.,.12,d+.17*fold.x*fold.y+.08*fold.x);
      a*=smoothstep(1.,.8,d);
      gl_FragColor=vec4(tint*(.86+.16*at.y+.1*fold.y)*a,a); return;
    }
    else if(kind<2.5){ float f=max(0.,1.-d); light=f*f; }
    else if(kind<3.5){ float f=max(0.,1.-dot(at,at)); light=f*f; }
    else if(kind<4.5) light=.30*pow(max(0.,1.-at.x),1.6)*pow(max(0.,1.-at.y*at.y),2.);
    else light=pow(max(0.,1.-d),2.)*1.1+2.*exp(-d*d*40.);
    gl_FragColor=vec4(tint*light*strength,0.);
  }`;

/** Two triangles for each run of four corners. */
export const quadIndices = (count: number) => {
  const indices = count > 16383 ? new Uint32Array(count * 6) : new Uint16Array(count * 6);
  for (let i = 0; i < count; i++)
    indices.set(
      [0, 1, 2, 0, 2, 3].map((k) => 4 * i + k),
      6 * i,
    );
  return indices;
};

export function townLife(scene: Scene, light: EnvironmentSystem & { readonly lampLevel: number }, tide: Tide) {
  const airs = new ShaderMaterial(
    'Lamps, smoke and beams',
    scene,
    { vertexSource, fragmentSource },
    {
      attributes: ['position', 'corner', 'shape', 'path'],
      uniforms: ['viewProjection', 'place', 'eye', 'clock', 'air'],
      needAlphaBlending: true,
    },
  );
  airs.backFaceCulling = false;
  airs.disableDepthWrite = true;
  airs.alphaMode = Constants.ALPHA_PREMULTIPLIED;
  const clock = new Vector4(),
    air = new Vector4();
  const engine = scene.getEngine();
  const attribute = (data: Float32Array | Int8Array | Uint8Array, kind: string, size: number, type?: number) =>
    new VertexBuffer(
      engine,
      data,
      kind,
      false,
      false,
      type === undefined ? size : 4,
      false,
      0,
      size,
      type,
      type !== undefined,
      type !== undefined,
      1,
      type !== undefined,
    );

  function figures(data: LifeMesh, land: TransformNode) {
    const mesh = new Mesh('Town life', scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, data.positions);
    mesh.setVerticesBuffer(attribute(data.normals, VertexBuffer.NormalKind, 3, VertexBuffer.BYTE));
    mesh.setVerticesBuffer(attribute(data.colors, VertexBuffer.ColorKind, 4, VertexBuffer.UNSIGNED_BYTE));
    mesh.setVerticesBuffer(attribute(data.anchors, 'lifeAnchor', 4));
    mesh.setVerticesBuffer(attribute(data.paths, 'lifePath', 4));
    mesh.setIndices(data.indices);
    const paint = new StandardMaterial('Town life', scene);
    paint.specularColor = Color3.Black();
    paint.backFaceCulling = false;
    paint.twoSidedLighting = true;
    new Figures(paint, tide, land);
    coastalAir(paint);
    mesh.material = paint;
    mesh.parent = land;
    mesh.isPickable = false;
    // The shader puts the figures far from where their vertices say.
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.onDisposeObservable.addOnce(() => paint.dispose());
    return {
      paint,
      setQuality(q: QualityPreset) {
        mesh.subMeshes[0]!.indexCount = data.quads[q === 'low' ? 0 : q === 'medium' ? 1 : 2]! * 6;
      },
    };
  }

  function glows(data: GlowMesh, land: TransformNode) {
    const mesh = new Mesh('Lamps and smoke', scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, data.anchors);
    mesh.setVerticesBuffer(
      new VertexBuffer(
        engine,
        data.corners,
        'corner',
        false,
        false,
        4,
        false,
        0,
        2,
        VertexBuffer.BYTE,
        false,
        true,
        1,
        true,
      ),
    );
    mesh.setVerticesBuffer(attribute(data.shapes, 'shape', 4));
    mesh.setVerticesBuffer(attribute(data.paths, 'path', 4));
    mesh.setIndices(quadIndices(data.anchors.length / 12));
    // Low draws part of the index buffer; Babylon sorts that submesh by its own bounds.
    mesh.subMeshes[0]!.setBoundingInfo(mesh.getBoundingInfo());
    mesh.material = airs;
    mesh.parent = land;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    mesh.onBeforeBindObservable.add(() => {
      const { wind, timeOfDayHours } = light.environment;
      const level = light.lampLevel,
        breeze = 0.35 + Math.min(1, wind.speedMs / 11);
      airs.setVector3('place', land.position);
      airs.setVector3('eye', scene.activeCamera!.globalPosition);
      airs.setVector4(
        'clock',
        clock.set(tide.timeSec, level, Math.max(1 - level, light.directDaylight ?? 0), timeOfDayHours),
      );
      airs.setVector4(
        'air',
        air.set(-Math.sin(wind.fromRad) * breeze, -Math.cos(wind.fromRad) * breeze, scene.fogDensity, 0),
      );
    });
    return {
      setQuality(q: QualityPreset) {
        mesh.subMeshes[0]!.indexCount = (q === 'low' ? data.low : data.anchors.length / 12) * 6;
      },
    };
  }
  return { figures, glows, dispose: () => airs.dispose() };
}
