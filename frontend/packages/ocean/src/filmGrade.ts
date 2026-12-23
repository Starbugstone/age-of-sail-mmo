import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RegisterMaterialPlugin } from '@babylonjs/core/Materials/materialPluginManager';
import { PBRBaseMaterial } from '@babylonjs/core/Materials/PBR/pbrBaseMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import look from '@shared/data/ocean/grade.json';

const glsl = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const vec3 = (rgb: readonly number[]) => `vec3(${rgb.map(glsl).join(',')})`;
const { shoulder, contrast, saturation, shadows, highlights } = look.film;

/**
 * The film look shared by every surface (docs/sea-rendering.md, Film grade): call filmGrade() on the
 * finished display colour, last. It takes no uniform and no texture, so it needs no extra pass on a
 * tile-based phone. Light above one rolls off instead of clipping.
 */
export const filmGradeGLSL = `
#ifndef FILM_GRADE
#define FILM_GRADE
vec3 filmGrade(vec3 c){
  c=max(c,vec3(0.));
  vec3 over=max(vec3(0.),c-${glsl(shoulder)});
  c=min(c,vec3(${glsl(shoulder)}))+${glsl(1 - shoulder)}*(1.-exp(-over*${glsl(1 / (1 - shoulder))}));
  c=mix(c,c*c*(3.-2.*c),${glsl(contrast)});
  float luma=dot(c,vec3(.299,.587,.114));
  c=mix(vec3(luma),c,${glsl(saturation)});
  return max(vec3(0.),c*mix(${vec3(shadows)},${vec3(highlights)},luma));
}
#endif
`;

/** CPU mirror of filmGrade(), for tests. */
export function filmGrade(rgb: readonly number[]): number[] {
  const c = rgb.map((x) => {
    const v = Math.max(0, x);
    const rolled = Math.min(v, shoulder) + (1 - shoulder) * (1 - Math.exp(-Math.max(0, v - shoulder) / (1 - shoulder)));
    return rolled + contrast * (rolled * rolled * (3 - 2 * rolled) - rolled);
  });
  const luma = 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;
  return c.map((v, i) =>
    Math.max(0, (luma + saturation * (v - luma)) * (shadows[i]! + luma * (highlights[i]! - shadows[i]!))),
  );
}

class FilmGradePlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'Film grade', 900, {}, true, true);
  }
  override getClassName() {
    return 'FilmGradePlugin';
  }
  override getCustomCode(stage: string): Record<string, string> | null {
    return stage === 'fragment'
      ? {
          CUSTOM_FRAGMENT_DEFINITIONS: filmGradeGLSL,
          CUSTOM_FRAGMENT_MAIN_END: 'gl_FragColor.rgb=filmGrade(gl_FragColor.rgb);',
        }
      : null;
  }
}

/** Grade every standard and PBR material made from now on. Custom shaders call filmGrade() themselves. */
export function gradeMaterials(): void {
  RegisterMaterialPlugin('Film grade', (material) =>
    material instanceof StandardMaterial || material instanceof PBRBaseMaterial ? new FilmGradePlugin(material) : null,
  );
}
