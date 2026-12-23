import { Constants } from '@babylonjs/core/Engines/constants';
import type { Material } from '@babylonjs/core/Materials/material';
import type { MaterialDefines } from '@babylonjs/core/Materials/materialDefines';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase';
import { RegisterMaterialPlugin } from '@babylonjs/core/Materials/materialPluginManager';
import { PBRBaseMaterial } from '@babylonjs/core/Materials/PBR/pbrBaseMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import { clamp, type QualityPreset } from '@aos/contracts';
import look from '@shared/data/ocean/grade.json';

const glsl = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : v.toFixed(5));
const vec3 = (rgb: readonly number[]) => `vec3(${rgb.map(glsl).join(',')})`;
const { over, saturation, shadows, highlights } = look.film;
const [a, b, d] = look.film.curve as [number, number, number];

const tint = highlights.map((v, i) => v - shadows[i]!);
// Low and Medium give each channel its own curve, which is the full grade of a grey: no luma and no
// saturation, a quarter of the instructions. The fourth power of x is small enough to join the third.
const lite = [
  shadows.map((s) => a * s),
  shadows.map((s, i) => b * s + a * tint[i]!),
  shadows.map((s, i) => d * s + (b + d) * tint[i]!),
] as const;

/**
 * The film look shared by every surface (docs/sea-rendering.md, Film grade): call filmGrade() on the
 * finished display colour, last. It takes no uniform and no texture, so it needs no extra pass on a
 * tile-based phone, and no exponential: it runs for every fragment of every surface.
 */
export const filmGradeGLSL = `
#ifndef FILM_GRADE
#define FILM_GRADE
#ifdef FILM_LITE
vec3 filmGrade(vec3 c){
  vec3 x=clamp(c,0.,1.);
  return x*(${vec3(lite[0])}+x*(${vec3(lite[1])}+x*${vec3(lite[2])}));
}
#else
vec3 filmGrade(vec3 c){
  vec3 x=clamp(c,0.,1.);
  x=x*(${glsl(a)}+x*(${glsl(b)}+x*${glsl(d)}))+${glsl(over)}*clamp(c-1.,0.,1.);
  float luma=dot(x,vec3(.299,.587,.114));
  x=max(vec3(0.),x*${glsl(saturation)}+luma*${glsl(1 - saturation)});
  return x*(${vec3(shadows)}+luma*${vec3(tint)});
}
#endif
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

let simple = false;

class FilmGradePlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'Film grade', 900, { FILM_GRADED: true }, true, true);
  }
  override prepareDefines(defines: MaterialDefines) {
    defines.FILM_GRADED = !simple;
  }
  override getClassName() {
    return 'FilmGradePlugin';
  }
  override getCustomCode(stage: string): Record<string, string> | null {
    return stage === 'fragment'
      ? {
          CUSTOM_FRAGMENT_DEFINITIONS: filmGradeGLSL,
          CUSTOM_FRAGMENT_MAIN_END: '#ifdef FILM_GRADED\ngl_FragColor.rgb=filmGrade(gl_FragColor.rgb);\n#endif\n',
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

/**
 * Standard and PBR materials are graded on High only. The curve hardly moves the middle tones of a hull
 * or a wall, and on an integrated GPU the grade costs more there than anywhere else.
 */
export function setGradeQuality(scene: Scene, quality: QualityPreset): void {
  if (simple === (quality !== 'high')) return;
  simple = !simple;
  for (const material of scene.materials) material.markAsDirty(Constants.MATERIAL_MiscDirtyFlag);
}
