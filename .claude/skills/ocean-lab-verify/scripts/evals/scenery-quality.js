// Read the actual material programs and the uniforms the active plugins bind at each preset.
const moduleUrl = performance.getEntriesByType('resource').find(e => e.name.includes('/@babylonjs_core_Engines_engine.js?')).name;
const { Engine } = await import(moduleUrl);
const scene = Engine.LastCreatedScene;
const gl = scene.getEngine()._gl;
const land = scene.getMeshByName('Rock shelf 1:1');
const sky = scene.getMeshByName('atmosphere');
const states = [];
let firstPrograms;
for(const quality of ['medium','low','high','medium']) {
  c.setQuality(quality);
  await c.nextFrames(4);
  await scene.whenReadyAsync();
  const programs = [land,sky].map(mesh=>mesh.subMeshes[0].effect.getPipelineContext().program);
  firstPrograms ??= programs;
  const cloudDetail=gl.getUniform(programs[1],gl.getUniformLocation(programs[1],'cloudDetail'));
  let coastDetail, ridgeStrength;
  const buffer={
    setTexture(){},
    updateFloat(name,value){if(name==='coastDetail') coastDetail=value;},
    updateFloat4(name,x,y,z,w){if(name==='landKey') ridgeStrength=w;},
  };
  land.material.pluginManager.getPlugin('Coastal pigment').bindForSubMesh(buffer);
  land.material.pluginManager.getPlugin('Island skylight').bindForSubMesh(buffer);
  states.push({quality,cloudDetail,coastDetail,ridgeStrength,samePrograms:programs.every((p,i)=>p===firstPrograms[i])});
}
return states;
