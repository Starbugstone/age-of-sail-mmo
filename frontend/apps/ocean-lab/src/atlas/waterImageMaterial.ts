import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Vector2, Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset, Vec2 } from '@aos/contracts';
import { quadIndices, type Tide } from './townLifeMaterial';
import { bed, seenM, type Bed, type WaterImages } from './waterImages';

/** Lays the light of each lamp of `waterImages.ts` on the water where a mirror would show it: from its foot
 * towards the eye, as long as its height asks for at this distance. Ripples tear it into dashes.
 * It begins at the first water on that way and ends at the next land, and never shows on dry ground. */

/** Metres after which the noise repeats. Tiles move in quarters of it, so the ripples stay where they are on the chart. */
const lapM = 2048;
/** Metres between two soundings on the way of a light. A mole that covers one post of `bed` reads as 7 m of land. */
const paceM = 6;

/** Metres of water at an offset from the middle of the tile. */
const seaGLSL = `uniform sampler2D bed;
  float seaAt(vec2 p){
    bool near=max(abs(p.x),abs(p.y))<${bed.nearM}.;
    vec2 uv=(p/(near?${2 * bed.nearM}.:${2 * bed.farM}.)+.5)*${bed.side - 1}./${bed.side}.+.5/${bed.side}.;
    vec2 post=textureLod(bed,uv,0.).rg*255.-128.;
    return (near?post.x:post.y)/${bed.perM}.;
  }`;

/** Metres from the foot to the first water on the way to the eye, or less than zero, and to the end of that water.
 * Soundings are taken at most `paceM` apart over the first 1,500 m, and closer near a low lamp. */
export const waterRunGLSL = `vec2 waterRun(vec2 foot,vec2 toEye,float reach){
    // A lamp right below the eye throws no light towards it.
    if(!(reach>0.)) return vec2(-1.,0.);
    float from=-1., to=reach;
    float pace=max(min(reach/24.,${paceM}.),reach/${Math.ceil(1500 / paceM)}.);
    int steps=min(int(reach/pace+.5),${Math.ceil(1500 / paceM)});
    for(int i=0;i<steps;i++){
      float d=pace*(float(i)+.5);
      float sea=seaAt(vec2(foot.x+toEye.x*d,foot.y+toEye.y*d));
      if(from<0.){ if(sea>.1) from=d-.5*pace; }
      else if(sea<0.){ to=d; break; }
    }
    return vec2(from,to);
  }`;

const vertexSource = `precision highp float;
  attribute vec3 position; attribute vec2 shape,corner;
  uniform mat4 viewProjection; uniform vec3 place,eye; uniform vec2 chart;
  // time, lamps and fog
  uniform vec4 air;
  varying vec2 at; varying vec2 water; varying float strength;
  ${seaGLSL}
  ${waterRunGLSL}
  void main(){
    vec3 foot=position+place;
    vec2 away=eye.xz-foot.xz;
    float range=length(away), up=max(1.5,eye.y);
    vec2 toEye=away/max(1.,range);
    // Ripples lean both ways and draw a light out into a long path.
    float top=shape.x+.12*range;
    float reach=range*top/(up+top);
    // No two lamps burn alike. Counted from the chart, so each keeps its own light from one tile to the next.
    vec2 post=(position.xz+chart)*${(2 * Math.PI) / lapM};
    float flame=.5+.5*sin(233.*post.x+391.*post.y);
    reach*=.6+.4*flame;
    float grazing=1.-up/length(vec2(max(1.,range-.5*reach),up));
    float fresnel=.05+.95*grazing*grazing*grazing;
    float seen=exp(-pow(.55*air.z*range,2.))*(1.-smoothstep(1500.,${seenM}.,range));
    strength=shape.y*seen*(.35+.65*fresnel)*air.y*(.7+.5*flame);
    gl_Position=vec4(2.,2.,2.,1.);
    if(strength<.01) return;
    vec2 run=waterRun(position.xz,toEye,reach);
    if(run.x<0.) return;
    float along=mix(run.x,run.y,corner.y);
    at=vec2(corner.x,along/reach);
    float width=max(.8,.0026*range)*(.55+1.5*at.y);
    vec2 p=foot.xz+toEye*along+vec2(toEye.y,-toEye.x)*corner.x*width*(1.-along/max(1.,range));
    water=p-place.xz;
    vec3 q=vec3(p.x,0.,p.y);
    // Over the ripples of a harbour, and no higher than the waterline of a boat.
    q+=(eye-q)*min(.035,.3/up);
    gl_Position=viewProjection*vec4(q,1.);
  }`;

const fragmentSource = `precision highp float;
  uniform vec4 air; uniform vec2 chart;
  varying vec2 at; varying vec2 water; varying float strength;
  float hash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  float noise(vec2 p,float lap){
    vec2 i=mod(floor(p),lap), j=mod(i+1.,lap), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(vec2(j.x,i.y)),f.x),mix(hash(vec2(i.x,j.y)),hash(j),f.x),f.y);
  }
  ${seaGLSL}
  void main(){
    float blur=smoothstep(.4,1.4,.875*length(fwidth(water)));
    float wet=smoothstep(0.,.8,seaAt(water));
    if(wet<=0.) discard;
    vec2 p=water+chart;
    float wide=noise(p*.125+vec2(air.x*.11,-air.x*.07),${lapM / 8}.);
    // Ripples narrower than a pixel only shimmer.
    float fine=.47;
    if(blur<1.) fine=mix(noise(p*.875+vec2(-air.x*.41,air.x*.34)+2.5*wide,${(lapM * 7) / 8}.),fine,blur);
    float t=at.y, across=abs(at.x+(1.1*(wide-.5)+.9*(fine-.5))*(.25+t)*.55);
    float body=(1.-smoothstep(.35,1.,across))*(1.-smoothstep(.35,1.,t+.55*(wide-.5)));
    float dash=smoothstep(.30,.58,.6*fine+.4*wide);
    float light=body*mix(1.,dash*1.5,.45+.5*t)*(1.-.8*t)*strength*wet;
    // It covers the blue below, or gold over blue turns grey.
    gl_FragColor=vec4(vec3(2.3,1.05,.26)*light,min(1.,2.4*light));
  }`;

export function waterImageMaterial(scene: Scene, light: { readonly lampLevel: number }, tide: Tide) {
  /** One for each tile: Babylon draws nothing with a material that still holds the soundings of a tile that is gone. */
  function material() {
    const paint = new ShaderMaterial(
      'Images on the water',
      scene,
      { vertexSource, fragmentSource },
      {
        attributes: ['position', 'shape', 'corner'],
        uniforms: ['viewProjection', 'place', 'eye', 'air', 'chart'],
        samplers: ['bed'],
        needAlphaBlending: true,
      },
    );
    paint.backFaceCulling = false;
    paint.disableDepthWrite = true;
    paint.alphaMode = Constants.ALPHA_PREMULTIPLIED;
    return paint;
  }
  const air = new Vector4();
  const engine = scene.getEngine();

  function build({ feet, shapes, corners, posts }: WaterImages & Bed, land: TransformNode, center: Vec2) {
    const count = feet.length / 12;
    const mesh = new Mesh('Images on the water', scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, feet);
    mesh.setVerticesBuffer(new VertexBuffer(engine, shapes, 'shape', false, false, 2));
    const { BYTE } = VertexBuffer;
    mesh.setVerticesBuffer(
      new VertexBuffer(engine, corners, 'corner', false, false, 2, false, 0, 2, BYTE, false, true, 1, true),
    );
    mesh.setIndices(quadIndices(count));
    mesh.parent = land;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    // Spray, smoke and lamps hang in the air above.
    mesh.alphaIndex = 0;
    const { TEXTUREFORMAT_RG } = Constants;
    const sounded = new RawTexture(
      posts,
      bed.side,
      bed.side,
      TEXTUREFORMAT_RG,
      scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE,
    );
    sounded.wrapU = sounded.wrapV = Texture.CLAMP_ADDRESSMODE;
    const lap = (n: number) => ((n % lapM) + lapM) % lapM;
    const paint = material();
    paint.setTexture('bed', sounded);
    paint.setVector2('chart', new Vector2(lap(center.x), lap(center.z)));
    mesh.material = paint;
    mesh.onDisposeObservable.addOnce(() => paint.dispose(false, true));
    mesh.onBeforeBindObservable.add(() => {
      paint.setVector3('place', land.position);
      paint.setVector3('eye', scene.activeCamera!.globalPosition);
      paint.setVector4('air', air.set(tide.timeSec, light.lampLevel, scene.fogDensity, 0));
    });
    return mesh;
  }
  function lay(images: WaterImages & Bed, land: TransformNode, center: Vec2) {
    let mesh: Mesh | undefined;
    return {
      /** Steps aside in the very frame in which the water of High brings its mirror.
       * On the way back its program is asked for with that of the water, `asked`. */
      follow(drawn: QualityPreset, asked: QualityPreset) {
        if (!mesh && (drawn !== 'high' || asked !== 'high')) {
          mesh = build(images, land, center);
          // Asked of the whole mesh, this also keeps the program when the next tile has no lamps.
          mesh.material!.isReady(mesh);
        }
        mesh?.setEnabled(drawn !== 'high');
      },
    };
  }
  return lay;
}
