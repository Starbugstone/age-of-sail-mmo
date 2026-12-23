import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial';
import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { Scene } from '@babylonjs/core/scene';

const TEXELS = 1024;
/** How the bytes of both cloth maps hold their values: colour below 1 / WEAR, slopes either side of the middle. */
export const WEAR = 0.6;
export const RELIEF = 0.6;
/** sailmaker.py: turns of gasket round a furled sail. */
export const GASKETS = 6;

const canvas = `
void main() {
  vec2 sheet = at;
  const float footprint = ${(1 / TEXELS).toFixed(6)};
  vec2 inset = min(sheet, 1. - sheet);
  float edge = min(inset.x, inset.y);
  float panel = 12. * sheet.x;
  float bolt = floor(panel + .5);
  float seam = abs(fract(panel + .5) - .5);
  // Two rows of stitching hold each lap. The bolt rope is sewn round the outside.
  float lap = 1. - smoothstep(.03, .055 + footprint * 8., seam);
  float stitch = (1. - smoothstep(0., .012 + footprint * 6., abs(seam - .045))) * (.4 + .6 * step(.4, fract(sheet.y * 90.)));
  float hem = 1. - smoothstep(.02, .034 + footprint, edge);
  float rope = 1. - smoothstep(.006, .011 + footprint, edge);
  float band = min(abs(sheet.y - .65), abs(sheet.y - .31));
  float reef = 1. - smoothstep(.011, .017 + footprint, band);
  // Clews and head earings carry a triangle of extra cloth.
  float corner = 1. - smoothstep(.17, .185 + footprint, inset.x + .8 * inset.y);
  float side = sign(.5 - sheet.x);
  float foot = 1. - sheet.y;
  float fan = 1. - smoothstep(.02, .5, inset.x + .56 * foot);
  float tension = fan * sin(9. * atan(foot + .04, inset.x + .02) + 6. * inset.x);
  float pinch = exp(-7. * sheet.y) * sin(panel * 6.283185 + 2.7 * sin(31. * sheet.x + 8. * sheet.y));
  float fold = sin(6.283185 * panel + .55 * sin(sheet.y * 10. + panel * .48));
  float flute = sin(3.14159 * panel + .74 * sin(7. * sheet.y));
  float tie = abs(fract(panel + .17 * foot) - .525);
  float twine = 1. - smoothstep(.012, .036 + footprint * 4., abs(tie - .035));
  float nettle = (1. - smoothstep(.014, .032, abs(band - .014))) * twine;
  float thick = clamp(.3 * lap + .85 * hem + .5 * reef + .55 * corner + .6 * nettle, 0., 1.);
#ifdef RELIEF_MAP
  // A furled sail is one hard roll: long tucks along the yard, pulled in at each gasket.
  float tuck = sin(sheet.y * 41. + 1.7 * sin(${GASKETS}. * sheet.x * 6.283185) + 2. * sin(sheet.x * 23.));
  float across = .07 * fold + .21 * pinch + .2 * lap * sign(fract(panel) - .5) - .17 * side * tension + .1 * flute;
  float along = .12 * tension + .1 * reef;
  gl_FragColor = vec4(.5 + ${RELIEF} * vec2(across, along), .5 + .5 * tuck, 1.);
#else
  // No two bolts of flax bleach alike. Weather runs down from the yard, and the foot chafes brown.
  float bleach = fract(sin(bolt * 17.31 + 2.7) * 43.7) - .5;
  float mend = step(.93, fract(sin(dot(vec2(bolt, floor(sheet.y * 9.)), vec2(12.99, 78.23))) * 437.5));
  float run = sin(sheet.x * 61. + 3. * sin(sheet.y * 5.)) * sin(sheet.x * 23. + 1.3);
  vec3 flax = vec3(1.2, 1.165, 1.1) * (1. + .13 * bleach - .1 * mend);
  flax *= mix(vec3(1.), vec3(.86, .77, .63), clamp(.6 * fan * foot + .2 * run * foot + .42 * smoothstep(.72, 1., sheet.y), 0., 1.));
  vec3 worn = flax * (1. - .2 * thick - .2 * fan + .09 * tension + .08 * flute + .03 * fold + .16 * pinch - .3 * stitch - .3 * nettle);
  worn = mix(worn, vec3(.5, .38, .25) * (.8 + .35 * sin((sheet.x + sheet.y) * 620.)), rope * .85);
  gl_FragColor = vec4(${WEAR} * worn, thick);
#endif
}`;

/** Part of the hull the weathering covers, in metres of the common 30 m loft: start and length, foot and height. */
export const WEATHER = { z: -16, lengthM: 34, y: -2, heightM: 11 };

const timber = `
void main() {
  float z = ${WEATHER.z}. + ${WEATHER.lengthM}. * at.x, y = ${WEATHER.y}. + ${WEATHER.heightM}. * at.y;
  // Silvered where sun and boots reach, dark and streaked down the sides.
  float cloud = sin(z * 1.13 + 1.9 * sin(y * .9)) * sin(y * 1.7 + z * .37);
  float streak = sin(z * 7.3 + .6 * sin(y * 1.4)) * sin(z * 2.9 + 1.1);
  // Salt dries in thin runs above the boot top. Weed and slime hold on below it.
  float tide = y + .12 * sin(z * 3.1) + .06 * sin(z * 11.7);
  float runs = sin(z * 23. + 2. * sin(z * 5.1) + .7 * sin(y * 2.3)) + .8 * sin(z * 9.7 + 1.3);
  float salt = (1. - smoothstep(.5, 2.3, tide + .4 * sin(z * 6.3))) * smoothstep(.15, .5, tide) * smoothstep(.3, 1.7, runs);
  float weed = 1. - smoothstep(-.05, .36, tide);
  // Paint and tar wear thin along the wales, down to the wood where the boats rub.
  float rub = sin(z * 2.7 + 1.9 * sin(y * 3.1)) * sin(y * 5.3 + 1.3 * sin(z * 1.9));
  float scratch = sin(y * 47. + 2. * sin(z * 1.3)) * sin(z * 3.1 + 1.7 * sin(y * 13.));
  gl_FragColor = vec4(.5 + .5 * vec2(cloud, streak), .5 + .5 * salt - .5 * weed, smoothstep(.45, 1.3, rub + .55 * scratch));
}`;

export interface SurfaceMaps {
  /** Wear of the cloth, and in alpha how much of it lies double. */
  readonly wear: BaseTexture;
  /** Slopes across and down the sheet, then the tucks of a furled roll. */
  readonly relief: BaseTexture;
  /** Hull weathering by station and height: silvering, streaks, salt over weed, and paint worn through. */
  readonly weather: BaseTexture;
}

function paint(scene: Scene, name: string, pattern: string, plain: readonly number[]) {
  const blank = RawTexture.CreateRGBATexture(new Uint8Array(plain), 1, 1, scene, false, false);
  const quad = new Mesh(name, scene);
  scene.removeMesh(quad);
  const data = new VertexData();
  data.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
  data.indices = [0, 1, 2, 0, 2, 3];
  data.applyToMesh(quad);
  const material = new ShaderMaterial(
    name,
    scene,
    {
      vertexSource: `precision highp float;
      attribute vec3 position;
      varying vec2 at;
      void main() {
        at = .5 + .5 * position.xy;
        gl_Position = vec4(position, 1.);
      }`,
      fragmentSource: `precision highp float;\nvarying vec2 at;\n${pattern}`,
    },
    { attributes: ['position'], uniforms: [] },
  );
  material.backFaceCulling = false;
  quad.material = material;
  const target = new RenderTargetTexture(name, TEXELS, scene, { generateMipMaps: true, generateDepthBuffer: false });
  target.updateSamplingMode(Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
  target.anisotropicFilteringLevel = 4;
  target.wrapU = target.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  target.ignoreCameraViewport = true;
  target.renderParticles = target.renderSprites = false;
  target.renderList = [quad];

  let painted = false;
  function repaint() {
    painted = false;
    const waiting = scene.onBeforeRenderObservable.add(() => {
      if (!target.isReadyForRendering()) return;
      waiting.remove();
      target.render();
      painted = true;
    });
  }
  repaint();
  scene.getEngine().onContextRestoredObservable.add(repaint);
  return () => (painted ? target : blank);
}

const maps = new WeakMap<Scene, SurfaceMaps>();

/** Seams, stains, creases and weathering do not move. Paint them once for every ship in the scene. */
export function surfaceMaps(scene: Scene): SurfaceMaps {
  let made = maps.get(scene);
  if (!made) {
    const wear = paint(scene, 'cloth wear', canvas, [168, 163, 153, 30]);
    const relief = paint(scene, 'cloth relief', '#define RELIEF_MAP' + canvas, [128, 128, 128, 255]);
    const weather = paint(scene, 'timber weather', timber, [128, 128, 128, 0]);
    made = {
      get wear() {
        return wear();
      },
      get relief() {
        return relief();
      },
      get weather() {
        return weather();
      },
    };
    maps.set(scene, made);
  }
  return made;
}
