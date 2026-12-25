// lab-eval.sh body. Paused at 100 s, Medium, no HUD, furled sails and wildlife off.
// Return lossless canvas images keyed by view so all views can share one browser launch.
const moduleUrl = performance.getEntriesByType('resource').find(e => e.name.includes('/@babylonjs_core_Engines_engine.js?')).name;
const { Engine } = await import(moduleUrl);
const scene = Engine.LastCreatedScene;
const camera = scene.activeCamera;

// Name, ship X/Z, heading, zoom, hour, weather. The deck views also fix an eye and a target in world metres.
const shots = [
  ['island-range', 0, -2200, 4, .5, 12, 'calm'],
  ['island-middle', 85, -530, 3, .32, 16, 'breeze'],
  ['calavelastra-midday', 87, -19, 30, .19, 12, 'calm'],
  ['golden-hour', 87, -19, 30, .19, 18.3, 'calm'],
  ['overcast', 87, -19, 30, .19, 13, 'storm'],
  ['night', 87, -19, 30, .19, 23, 'calm'],
  ['torre-grigia', 2055, -1450, 55, .15, 16.3, 'calm'],
  ['beach-deck', -350, 670, 8, 0, 15, 'calm', [-347, 6, 672], [-336, 8, 780]],
  ['cliff-deck', 1220, -179, 2, 0, 16, 'calm', [1224, 7, -177], [1228, 23, -60]],
  ['low-torre', 2055, -1450, 55, .15, 16.3, 'calm'],
  ['high-velastra', 87, -19, 30, .19, 12, 'calm'],
  ['sun-facing', 0, -2200, 0, .2, 18.3, 'calm', [0,8,-2200], [-100,22,-2239]],
  ['moon-facing', 0, -2200, 0, .2, 23, 'calm', [0,8,-2200], [-86,18,-2264]],

];
const images = {};
const oliveCounts = {};
for (const [id, x, z, headingDeg, zoom, hour, sea, eye, target] of shots) {
  c.setQuality(id==='low-torre'?'low':id==='high-velastra'?'high':'medium');
  c.setEnvironment({ hour, sea });
  c.setPose({ x, z, headingDeg, speedKn: 0 });
  c.setZoom(zoom);
  c.setOrbit(0);
  c.step(0);
  const position = eye && camera.position.clone().set(...eye);
  const observer = position && scene.onBeforeRenderObservable.add(() => {
    camera.target.set(...target);
    camera.setPosition(position);
  });
  await c.nextFrames(4);
  await scene.whenReadyAsync();
  images[id] = await new Promise(resolve => scene.onAfterRenderObservable.addOnce(() => {
    const data = scene.getEngine().getRenderingCanvas().toDataURL('image/png');
    resolve(data.split(',')[1]);
  }));
  oliveCounts[id] = Object.fromEntries([0, 1].map(lod => {
    const mesh = scene.getMeshByName('olive-' + lod);
    return ['olive-' + lod, mesh?.isEnabled() ? mesh.thinInstanceCount : 0];
  }));
  if (observer) scene.onBeforeRenderObservable.remove(observer);
}
// Keep the focus fixed and render twice in one browser task so only the direct ridge shadow varies.
c.setQuality('medium');
c.setEnvironment({ hour: 17.8, sea: 'calm' });
c.setPose({ x: -350, z: 670, headingDeg: 240, speedKn: 0 });
c.setZoom(0);
c.step(0);
const eye = camera.position.clone().set(-425, 24, 641);
const fixCamera = scene.onBeforeRenderObservable.add(() => {
  camera.target.set(-765, 20, 511);
  camera.setPosition(eye);
});
const restores = [];
try {
  await c.nextFrames(4);
  await scene.whenReadyAsync();
  const canvas = scene.getEngine().getRenderingCanvas();
  scene.render(false);
  images['ridge-on'] = canvas.toDataURL('image/png').split(',')[1];
  for (const material of scene.materials) {
    const plugin = material.pluginManager?.getPlugin('Island skylight');
    if (!plugin) continue;
    const original = plugin.bindForSubMesh;
    plugin.bindForSubMesh = (buffer, ...args) => {
      original.call(plugin, buffer, ...args);
      buffer.updateFloat('landDirect', 0);
    };
    restores.push(() => { plugin.bindForSubMesh = original; });
  }
  if (!restores.length) throw Error("No 'Island skylight' material, so ridge-off would equal ridge-on");
  scene.resetCachedMaterial();
  scene.render(false);
  images['ridge-off'] = canvas.toDataURL('image/png').split(',')[1];
  if (images['ridge-off'] === images['ridge-on']) throw Error('The ridge shadow changed no pixel');
} finally {
  for (const restore of restores) restore();
  scene.resetCachedMaterial();
  scene.onBeforeRenderObservable.remove(fixCamera);
}
// Prefix the eval body with "const includeOliveCounts = true;" to return draw counts with the images.
return typeof includeOliveCounts !== 'undefined' && includeOliveCounts ? { images, oliveCounts } : images;
