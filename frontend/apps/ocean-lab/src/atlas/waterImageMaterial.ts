import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Vector4 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { QualityPreset } from '@aos/contracts';
import { quadIndices, type Tide } from './townLifeMaterial';
import type { WaterImages } from './waterImages';

/** Lays each strip of `waterImages.ts` on the water where a mirror would show it: from its foot
 * towards the eye, as long as its height asks for at this distance. Ripples tear it into dashes. */

const vertexSource = `precision highp float;
  attribute vec3 position; attribute vec4 shape,tone; attribute vec2 corner;
  uniform mat4 viewProjection; uniform vec3 place,eye,white;
  // time, lamps and fog
  uniform vec4 air;
  varying vec2 at; varying vec2 water; varying vec3 tint; varying float strength,lamp,own;
  void main(){
    vec3 foot=position+place;
    vec2 away=eye.xz-foot.xz;
    float range=length(away), up=max(1.5,eye.y);
    vec2 toEye=away/max(1.,range);
    lamp=step(.5,tone.a); own=shape.w; at=corner;
    // Ripples lean both ways and draw a light out into a long path; a wall only frays.
    float top=mix(shape.x*1.5,shape.x+.12*range,lamp);
    float reach=range*top/(up+top), along=reach*corner.y;
    float width=mix(shape.y,max(.8,.0026*range)*(.55+1.5*corner.y),lamp);
    vec2 p=foot.xz+toEye*along+vec2(toEye.y,-toEye.x)*corner.x*width*(1.-along/max(1.,range));
    water=p-place.xz;
    float grazing=1.-up/length(vec2(max(1.,range-.5*reach),up));
    float fresnel=.05+.95*grazing*grazing*grazing;
    float seen=exp(-pow(.55*air.z*range,2.))*smoothstep(2600.,1500.,range);
    strength=shape.z*seen*mix(fresnel,.35+.65*fresnel,lamp)*mix(1.,air.y,lamp);
    tint=mix(tone.rgb*white*.58,tone.rgb,lamp);
    if(strength<.01){ gl_Position=vec4(2.,2.,2.,1.); return; }
    vec3 q=vec3(p.x,0.,p.y);
    // Over the crests, and short of any hull standing in front.
    q+=(eye-q)*min(.035,1.1/up);
    gl_Position=viewProjection*vec4(q,1.);
  }`;

const fragmentSource = `precision highp float;
  uniform vec4 air;
  varying vec2 at; varying vec2 water; varying vec3 tint; varying float strength,lamp,own;
  float hash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
  float noise(vec2 p){
    vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
  }
  void main(){
    float wide=noise(water*.13+vec2(air.x*.11,-air.x*.07));
    float fine=noise(water*.85+vec2(-air.x*.41,air.x*.34)+2.5*wide);
    // Ripples narrower than a pixel only shimmer.
    fine=mix(fine,.47,smoothstep(.4,1.4,.85*length(fwidth(water))));
    float t=at.y, across=abs(at.x+(1.1*(wide-.5)+.9*(fine-.5))*(.25+t)*(1.-.45*lamp));
    float body=1.-smoothstep(.35,1.,across);
    float tip=1.-smoothstep(.35,1.,t+.55*(wide-.5));
    float dash=smoothstep(.30,.58,.6*fine+.4*wide);
    if(lamp>.5){
      float light=body*tip*mix(1.,dash*1.5,.45+.5*t)*(1.-.45*t);
      gl_FragColor=vec4(tint*light*strength*1.5,0.);
      return;
    }
    // The far end thins out, or a tower would leave pieces of itself adrift.
    float a=strength*body*tip*(1.-t)*(1.-.3*t)*mix(1.,dash,.35+.4*t);
    // Lit windows, one here and one there.
    float pane=smoothstep(.45,.95,cos(at.x*4.+own*6.2832))*smoothstep(.35,.62,fine)*step(.35,fract(own*7.3));
    vec3 color=tint+vec3(1.,.58,.22)*air.y*.8*pane;
    gl_FragColor=vec4(color*a,a);
  }`;

export function waterImageMaterial(
  scene: Scene,
  light: { readonly lampLevel: number; readonly whiteLight: Vector3 },
  tide: Tide,
) {
  const paint = new ShaderMaterial(
    'Images on the water',
    scene,
    { vertexSource, fragmentSource },
    {
      attributes: ['position', 'shape', 'tone', 'corner'],
      uniforms: ['viewProjection', 'place', 'eye', 'white', 'air'],
      needAlphaBlending: true,
    },
  );
  paint.backFaceCulling = false;
  paint.disableDepthWrite = true;
  paint.alphaMode = Constants.ALPHA_PREMULTIPLIED;
  const air = new Vector4();
  const engine = scene.getEngine();

  function lay({ feet, shapes, tones, corners }: WaterImages, land: TransformNode) {
    const count = feet.length / 12;
    const mesh = new Mesh('Images on the water', scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, feet);
    mesh.setVerticesBuffer(new VertexBuffer(engine, shapes, 'shape', false, false, 4));
    const bytes = (data: Uint8Array | Int8Array, kind: string, size: number, type: number, normalized: boolean) =>
      new VertexBuffer(engine, data, kind, false, false, size, false, 0, size, type, normalized, true, 1, true);
    mesh.setVerticesBuffer(bytes(tones, 'tone', 4, VertexBuffer.UNSIGNED_BYTE, true));
    mesh.setVerticesBuffer(bytes(corners, 'corner', 2, VertexBuffer.BYTE, false));
    mesh.setIndices(quadIndices(count));
    mesh.material = paint;
    mesh.parent = land;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    // Spray, smoke and lamps hang in the air above.
    mesh.alphaIndex = 0;
    mesh.onBeforeBindObservable.add(() => {
      paint.setVector3('place', land.position);
      paint.setVector3('eye', scene.activeCamera!.globalPosition);
      paint.setVector3('white', light.whiteLight);
      paint.setVector4('air', air.set(tide.timeSec, light.lampLevel, scene.fogDensity, 0));
    });
    return {
      setQuality(q: QualityPreset) {
        mesh.setEnabled(q !== 'high');
      },
    };
  }
  return { lay, dispose: () => paint.dispose() };
}
