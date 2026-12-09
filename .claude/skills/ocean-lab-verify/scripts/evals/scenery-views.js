// lab-eval.sh body. Paused Medium, t=100, no HUD, furled sails and wildlife off.
const url = performance.getEntriesByType('resource').find(e=>e.name.includes('/@babylonjs_core_Engines_engine.js?')).name;
const {Engine} = await import(url);
const scene = Engine.LastCreatedScene, camera=scene.activeCamera;
const shots=[
  ['island-range',0,-2200,4,.5,12,'calm'],
  ['island-middle',85,-530,3,.32,16,'breeze'],
  ['calavelastra-midday',87,-19,30,.19,12,'calm'],
  ['golden-hour',87,-19,30,.19,18.3,'calm'],
  ['overcast',87,-19,30,.19,13,'storm'],
  ['night',87,-19,30,.19,23,'calm'],
  ['torre-grigia',2055,-1450,55,.15,16.3,'calm'],
  ['beach-deck',-350,670,8,0,15,'calm',[-347,6,672],[-336,8,780]],
  ['cliff-deck',1220,-179,2,0,16,'calm',[1224,7,-177],[1228,23,-60]]
];
const images={};
for(const [id,x,z,headingDeg,zoom,hour,sea,eye,target] of shots){
 c.setEnvironment({hour,sea}); c.setPose({x,z,headingDeg,speedKn:0}); c.setZoom(zoom); c.setOrbit(0);
 c.step(0);
 const observer=eye && scene.onBeforeRenderObservable.add(()=>{
   camera.target.set(...target); camera.setPosition(camera.position.clone().set(...eye));
 });
 await c.nextFrames(4);
 console.warn('scenery view '+id+' drawn');
 await Promise.race([scene.whenReadyAsync(), new Promise((_,reject)=>setTimeout(()=>reject(new Error('Scene readiness at '+id+': '+scene.meshes.filter(m=>m.isEnabled()&&!m.isReady(true)).map(m=>m.name).join(', '))),60000))]);
 images[id]=await new Promise(r=>scene.onAfterRenderObservable.addOnce(()=>r(scene.getEngine().getRenderingCanvas().toDataURL('image/png').split(',')[1])));
 if(observer) scene.onBeforeRenderObservable.remove(observer);
}
return images;
