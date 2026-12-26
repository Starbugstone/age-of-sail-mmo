// Paused Banco bout, furled sails. Compare the same lifted catch with and without its meshes.
const moduleUrl = performance.getEntriesByType('resource').find(e => e.name.includes('/@babylonjs_core_Engines_engine.js?')).name;
const { Engine } = await import(moduleUrl);
const scene = Engine.LastCreatedScene;
const cast = c.cast();
if (!cast.ok || !cast.receipt.bout) throw Error('Expected to cast during a Banco feeding bout');
c.step(121);
const haul = c.haul();
if (!haul.ok || !haul.receipt.units) throw Error('Expected a settled catch');
c.step(6);
const rows = [];
for (const quality of ['low','medium','high']) {
  c.setQuality(quality);
  c.setZoom(0.06);
  c.step(0);
  await c.nextFrames(3);
  await scene.whenReadyAsync();
  await c.nextFrames(2);
  const net = c.inspect().ship.net;
  const visible = c.frameStats().window.drawCalls;
  const gear = scene.meshes.filter(m => ['net cork','net fish','net knotted hemp'].includes(m.name));
  try {
    for (const mesh of gear) mesh.isVisible = false;
    await c.nextFrames(2);
    const hidden = c.frameStats().window.drawCalls;
    if (!net.drawCalls) throw Error(quality + ': no net was drawn, so nothing was measured');
    if (visible - hidden !== net.drawCalls) throw Error(JSON.stringify({quality, visible, hidden, net}));
    rows.push({quality, visible, hidden, netDraws: net.drawCalls, corks: net.floatCount, fish: net.fishCount});
  } finally {
    for (const mesh of gear) mesh.isVisible = true;
  }
}
return {catchBaskets: haul.receipt.units, rows};
