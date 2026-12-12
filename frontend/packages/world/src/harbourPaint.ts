import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer';

export class HarbourPaint extends MaterialPluginBase {
  constructor(mat: StandardMaterial) {
    super(mat, 'Harbour weathering and lamplight', 306, {}, true, true);
  }
  light = 0;
  override getUniforms() {
    return { ubo: [{ name: 'windowLight', size: 1, type: 'float' }], fragment: 'uniform float windowLight;' };
  }
  override bindForSubMesh(buffer: UniformBuffer) {
    buffer.updateFloat('windowLight', this.light);
  }
  override getCustomCode(stage: string): Record<string, string> {
    if (stage === 'vertex')
      return {
        CUSTOM_VERTEX_DEFINITIONS: 'varying float harbourTile;',
        CUSTOM_VERTEX_MAIN_END: `
        harbourTile=-1.;
        #ifdef UV1
          vec2 pigmentIndex=floor(uv*4.);
          harbourTile=pigmentIndex.x+4.*pigmentIndex.y;
        #endif`,
      };
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'varying float harbourTile;',
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        float glow=0.;
        #ifdef DIFFUSE
          // harbour_paint.py atlas, four columns. V runs downwards after glTF import.
          vec2 tile=vDiffuseUV*4.;
          float pigment=floor(harbourTile+.5);
          vec2 st=fract(tile);
          vec3 point=vPositionW;
          float stain=sin(dot(point.xz,vec2(.34,.48))+.18*point.y);
          if(pigment<2.){
            float eaves=1.-smoothstep(.03,.24,st.y);
            baseColor.rgb*=mix(vec3(.81,.86,.89),vec3(1.11,1.09,1.03),.5+.5*stain)*(1.-.39*eaves);
          }else if(pigment==4. || pigment==5.){
            baseColor.rgb*=vec3(1.07,.91,.85)*(.92+.11*stain);
          }else if(pigment==9.){
            float bar=min(abs(st.x-.5),abs(st.y-.5));
            float pane=smoothstep(.018,.056,bar);
            float lamp=.63+.37*sin(dot(point,vec3(.39,.73,-.28)));
            glow=(.29+.71*pane)*lamp*windowLight;
          }
          baseColor.rgb*=mix(vec3(.37,.45,.47),vec3(1.),smoothstep(.17,1.61,point.y+.15*stain));
        #endif`,
      CUSTOM_FRAGMENT_BEFORE_FOG: 'color.rgb+=glow*vec3(1.36,.75,.25);',
    };
  }
}
