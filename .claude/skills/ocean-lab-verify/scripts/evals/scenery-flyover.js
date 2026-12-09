// Fixed 5 s tracking shot across the approach to Cala Velastra. media.sh advances the paused clock.
const moduleUrl = performance.getEntriesByType('resource').find(e => e.name.includes('/@babylonjs_core_Engines_engine.js?')).name;
const { Engine } = await import(moduleUrl);
const scene = Engine.LastCreatedScene;
const camera = scene.activeCamera;
await scene.whenReadyAsync();
let frame = 0;
const step = c.step.bind(c);
c.step = seconds => { step(seconds); frame++; };
scene.onBeforeRenderObservable.add(() => {
  const t = Math.min(1,frame/150);
  camera.target.set(127 + 16*t,18,151 + 6*t);
  camera.alpha = -1.96 + .24*t;
  camera.beta = 1.34 - .055*t;
  camera.radius = 252 - 35*t;
});
await c.nextFrames(4);

// Hold the rendered frame while Playwright copies it, including on slow software GL.
const engine = scene.getEngine();
const loop = engine.activeRenderLoops[0];
engine.stopRenderLoop();
c.nextFrames = async n => {
  for (let i=0; i<n; i++) await new Promise(resolve => requestAnimationFrame(() => {
    engine.beginFrame();
    loop();
    engine.endFrame();
    resolve();
  }));
};
return {frames:150,eye:camera.position.asArray(),target:camera.target.asArray()};
