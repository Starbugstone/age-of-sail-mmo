// media.sh setup, with the ship at the chart mark. Step the orbit once per simulation frame.
const moduleUrl = performance.getEntriesByType('resource').find(e => e.name.includes('/@babylonjs_core_Engines_engine.js?')).name;
const { Engine } = await import(moduleUrl);
const scene = Engine.LastCreatedScene;
const camera = scene.activeCamera;
await scene.whenReadyAsync();

const torre = c.pose().x > 1000;
const target = torre ? [2198, 7, -1395] : [135, 9, 147];
let frame = 0;
const step = c.step.bind(c);
c.step = seconds => { step(seconds); frame++; };
scene.onBeforeRenderObservable.add(() => {
  camera.target.set(...target);
  camera.alpha = (torre ? -2.55 : 2.55) + frame * 0.003;
  camera.beta = 0.995;
  camera.radius = 85;
});
await c.nextFrames(4);

// Leave the last frame in the compositor while Playwright takes its screenshot.
// media.sh calls nextFrames(1) immediately after each fixed step.
const engine = scene.getEngine();
const loop = engine.activeRenderLoops[0];
engine.stopRenderLoop();
c.nextFrames = async n => {
  for (let i = 0; i < n; i++) await new Promise(resolve => requestAnimationFrame(() => {
    engine.beginFrame();
    loop();
    engine.endFrame();
    resolve();
  }));
};
return { target, eye: camera.position.asArray(), near: camera.minZ, far: camera.maxZ };
