// lab-eval.sh body. Paused at 100 s, Medium, no HUD, furled sails and wildlife off.
// Return lossless canvas images keyed by view so all nine can share one browser launch.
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
];
const images = {};
for (const [id, x, z, headingDeg, zoom, hour, sea, eye, target] of shots) {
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
  if (observer) scene.onBeforeRenderObservable.remove(observer);
}
return images;
