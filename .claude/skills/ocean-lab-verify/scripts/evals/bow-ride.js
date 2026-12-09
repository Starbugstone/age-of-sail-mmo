// lab-eval body (journeys/wildlife.md, bow ride): drives the real @aos/wildlife-view motion layer,
// loaded from the lab's Vite server, with a flat sea and deep water, so the ride is measured apart
// from the live scene. Three ships beside one four-dolphin lane: still, moving at 4 kn, and moving at
// 4 kn under reduced motion. Returns the lead dolphin (t, x, z) per ship and the highest leap.
const { createWildlifeMotion } = await import('/@fs/app/frontend/packages/wildlife-view/src/motion/index.ts');
const knots = 1852 / 3600;
const pod = {
  key: 'probe/pod', speciesId: 'bottlenose-dolphin', layer: 'cell', startUtcSec: 0, endUtcSec: 600, count: 4,
  track: { kind: 'lane', laneId: 'shelf', from: { x: 24, z: 0 }, to: { x: 224, z: 0 }, startM: 0, speedMs: 1, direction: 1 },
};
const conditions = { season: 'summer', seaState: 'breeze', dayPhase: 'day', visibilityM: 12500 };
const make = (speedKn) => createWildlifeMotion({
  quality: 'high',
  ship: () => ({ pos: { x: 0, z: 0 }, headingRad: 0, speedMs: speedKn * knots }),
  world: { bounds: { minX: -4000, maxX: 4000, minZ: -4000, maxZ: 4000 }, elevationAt: () => -30 },
  sampler: { heightAt: () => 0, sample: () => { throw Error('allocating sample'); } },
});
const lanes = { ownShipRiding: make(4), stillShip: make(0), reducedMotion: make(4) };
const frame = (t, reduced) => ({ timeSec: t, dtSec: 1 / 30, reducedMotion: reduced, camera: { globalPosition: { x: 0, z: -40 } } });
const lead = {};
for (const [name, m] of Object.entries(lanes)) {
  lead[name] = [];
  for (const t of [0, 12, 100]) {
    m.setEvents([pod], conditions, t);
    m.update(frame(t, name === 'reducedMotion'));
    const b = m.batches.find((x) => x.speciesId === 'bottlenose-dolphin');
    lead[name].push([t, +b.data[0].toFixed(2), +b.data[2].toFixed(2)]);
  }
}
// Highest leap on a flat sea (surface y = 0) over ten seconds, normal and reduced.
const arcs = {};
for (const reduced of [false, true]) {
  const m = make(0);
  m.setEvents([pod], conditions, 0);
  let top = -Infinity;
  for (let i = 0; i < 300; i++) {
    m.update(frame(i / 30, reduced));
    const b = m.batches.find((x) => x.speciesId === 'bottlenose-dolphin');
    for (let j = 0; j < b.count; j++) top = Math.max(top, b.data[j * 8 + 1]);
  }
  arcs[reduced ? 'reduced' : 'normal'] = +top.toFixed(3);
}
return { lead, arcs };
