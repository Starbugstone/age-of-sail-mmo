import type { Material } from '@babylonjs/core/Materials/material';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RegisterMaterialPlugin } from '@babylonjs/core/Materials/materialPluginManager';
import { PBRBaseMaterial } from '@babylonjs/core/Materials/PBR/pbrBaseMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { clamp } from '@aos/contracts';
import look from '@shared/data/ocean/grade.json';

const glsl = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : v.toFixed(5));
const vec3 = (rgb: readonly number[]) => `vec3(${rgb.map(glsl).join(',')})`;
const { over, saturation, shadows, highlights } = look.film;
const [a, b, d] = look.film.curve as [number, number, number];

/**
 * The film look shared by every surface (docs/sea-rendering.md, Film grade): call filmGrade() on the
 * finished display colour, last. It takes no uniform and no texture, so it needs no extra pass on a
 * tile-based phone, and no exponential: it runs for every fragment of every surface.
 */
export const filmGradeGLSL = `
#ifndef FILM_GRADE
#define FILM_GRADE
vec3 filmGrade(vec3 c){
  vec3 x=clamp(c,0.,1.);
  x=x*(${glsl(a)}+x*(${glsl(b)}+x*${glsl(d)}))+${glsl(over)}*clamp(c-1.,0.,1.);
  float luma=dot(x,vec3(.299,.587,.114));
  x=max(vec3(0.),x*${glsl(saturation)}+luma*${glsl(1 - saturation)});
  return x*(${vec3(shadows)}+luma*${vec3(highlights.map((v, i) => v - shadows[i]!))});
}
#endif
`;

/** CPU mirror of filmGrade(). */
export function filmGrade(rgb: readonly number[]): number[] {
  const tone = rgb.map((v) => {
    const x = clamp(v, 0, 1);
    return x * (a + x * (b + x * d)) + over * clamp(v - 1, 0, 1);
  });
  const luma = 0.299 * tone[0]! + 0.587 * tone[1]! + 0.114 * tone[2]!;
  return tone.map(
    (v, i) => Math.max(0, luma + saturation * (v - luma)) * (shadows[i]! + luma * (highlights[i]! - shadows[i]!)),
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
