// Fixed-camera draw-order probe. Run paused, at the appropriate chart mark, on High.
const moduleUrl = performance.getEntriesByType('resource').find(e => e.name.includes('/@babylonjs_core_Engines_engine.js?')).name;
const { Engine } = await import(moduleUrl);
const scene = Engine.LastCreatedScene;
const camera = scene.activeCamera;
const gl = scene.getEngine()._gl;
await scene.whenReadyAsync();

const torre = c.pose().x > 1000;
const site = torre ? 'torre-grigia' : 'velastra';
const target = torre ? [2198, 7, -1395] : [135, 9, 147];
let radius = 85;
const orbit = scene.onBeforeRenderObservable.add(() => {
  camera.target.set(...target);
  camera.alpha = torre ? -2.55 : 2.55;
  camera.beta = 0.995;
  camera.radius = radius;
});

function pixels() {
  return new Promise(resolve => scene.onAfterRenderObservable.addOnce(() => {
    const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data);
    resolve(data);
  }));
}

function changed(a, b) {
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) >= 5) count++;
  }
  return count;
}

const rows = [];
try {
  for (radius of [85, 205, 600]) {
    await c.nextFrames(4);
    const levels = scene.meshes.filter(m => m.name.startsWith('harbour-' + site + '-lod') && m.isEnabled());
    if (levels.length !== 1 || !levels[0].name.endsWith('lod0')) throw Error('Expected the near harbour mesh');
    const mesh = levels[0];
    const original = mesh.getIndices().slice(), reversed = original.slice();
    for (let i = 0; i < original.length; i += 3) {
      for (let j = 0; j < 3; j++) reversed[i + j] = original[original.length - i - 3 + j];
    }
    const first = await pixels(), repeat = await pixels();
    let reversedFrame;
    try {
      mesh.setIndices(reversed);
      reversedFrame = await pixels();
    } finally {
      mesh.setIndices(original);
    }
    rows.push({ radius, repeat: changed(first, repeat), reversed: changed(repeat, reversedFrame), restored: changed(first, await pixels()) });
  }
  return { site, depthBits: gl.getParameter(gl.DEPTH_BITS), near: camera.minZ, far: camera.maxZ, rows };
} finally {
  scene.onBeforeRenderObservable.remove(orbit);
}
