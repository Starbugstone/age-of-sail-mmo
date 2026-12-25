// lab-eval.sh body for the harbour geometry table in docs/provenance/world.md.
// The dev server already loaded this copy of Engine. Read that scene without adding a player-facing debug switch.
const moduleUrl = performance.getEntriesByType('resource').find(e => e.name.includes('/@babylonjs_core_Engines_engine.js?')).name;
const { Engine } = await import(moduleUrl);
const scene = Engine.LastCreatedScene;
const gl = scene.getEngine()._gl;
const harbours = scene.meshes.filter(m => m.name.startsWith('harbour-'));
if (!harbours.length) throw Error('No harbour mesh in this scene, so there is nothing to measure');
const geometry = harbours.map(m => ({ name: m.name, triangles: m.getTotalIndices() / 3 }));
let draws = 0, triangles = 0;
const startFrame = scene.onBeforeRenderObservable.add(() => { draws = 0; triangles = 0; });
const restores = [];
for (const [method, countSlot, instanceSlot] of [
  ['drawElements', 1, null], ['drawArrays', 2, null],
  ['drawElementsInstanced', 1, 4], ['drawArraysInstanced', 2, 3],
]) {
  const original = gl[method];
  gl[method] = function (...args) {
    draws++;
    const [mode] = args, count = args[countSlot], instances = instanceSlot === null ? 1 : args[instanceSlot];
    if (mode === gl.TRIANGLES) triangles += (count / 3) * instances;
    if (mode === gl.TRIANGLE_STRIP || mode === gl.TRIANGLE_FAN) triangles += Math.max(count - 2, 0) * instances;
    return original.apply(this, args);
  };
  restores.push(() => { gl[method] = original; });
}

function measureFrame() {
  return new Promise(resolve => scene.onAfterRenderObservable.addOnce(() => {
    const active = scene.getActiveMeshes();
    const parts = active.data.slice(0, active.length).filter(m => harbours.includes(m)).map(m => m.name);
    resolve({ draws, triangles, parts });
  }));
}
const views = [
  { site: 'Velastra', x: 87, z: -19, headingDeg: 55, orbit: 37 },
  { site: 'Torre Grigia', x: 2055, z: -1450, headingDeg: 52, orbit: -22 },
  { site: 'Open sea', x: -2400, z: -2400, headingDeg: 225, orbit: 0 },
];
const rows = [];
try {
  for (const {site, x, z, headingDeg, orbit} of views) {
    c.setPose({x,z,headingDeg});
    c.setZoom(.4);
    c.setOrbit(orbit);
    c.step(1/30);
    for (const quality of ['low','medium','high']) {
      c.setQuality(quality);
      await c.nextFrames(4);
      await scene.whenReadyAsync();
      await c.nextFrames(4);
      const visible = await measureFrame();
      for (const mesh of harbours) mesh.isVisible = false;
      const hidden = await measureFrame();
      for (const mesh of harbours) mesh.isVisible = true;
      if (site !== 'Open sea' && (!visible.parts.length || visible.draws <= hidden.draws))
        throw Error(`${site}, ${quality}: the harbour was not drawn, so nothing was measured`);
      rows.push({site,quality,visible,hidden});
    }
  }
  return {geometry,rows};
} finally {
  for (const restore of restores) restore();
  for (const mesh of harbours) mesh.isVisible = true;
  scene.onBeforeRenderObservable.remove(startFrame);
}
