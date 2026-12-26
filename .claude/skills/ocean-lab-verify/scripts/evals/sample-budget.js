// lab-eval body (journeys/wildlife.md, sample limits): for each preset, setQuality, read the live
// schedule's event keys and inspect().wildlife counters, then feed those live events to the real
// motion layer at that preset for 90 frames with a counting wave sampler. Throws if the motion
// layer samples more than it reports, or if a preset had no animals to measure. inspect() also
// carries the live renderer's own counts.
const { createWildlifeMotion } = await import('/@fs/app/frontend/packages/wildlife-view/src/motion/index.ts');
await c.nextFrames(2);
const out = {};
for (const q of ['low', 'medium', 'high']) {
  c.setQuality(q);
  await c.nextFrames(1);
  const w = c.inspect().wildlife, p = c.pose(), t = p.simTimeSec;
  let calls = 0, worst = 0;
  const m = createWildlifeMotion({
    quality: q,
    ship: () => ({ pos: { x: p.x, z: p.z }, headingRad: 0, speedMs: 0 }),
    world: { bounds: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 }, elevationAt: () => -30 },
    sampler: {
      heightAt: (x, z, s) => { calls++; return Math.sin(x / 12 + s) * Math.cos(z / 17); },
      sample: () => { throw Error('allocating sample'); },
    },
  });
  m.setEvents(w.events, { season: 'summer', seaState: 'breeze', dayPhase: 'day', visibilityM: 12500 }, t);
  for (let i = 0; i < 90; i++) {
    calls = 0;
    m.update({ timeSec: t + i / 30, dtSec: 1 / 30, reducedMotion: false, camera: { globalPosition: { x: p.x, z: p.z - 40 } } });
    worst = Math.max(worst, m.samplesUsed);
    if (calls !== m.samplesUsed) throw Error('uncounted samples');
    if (m.samplesUsed > m.sampleBudget) throw Error(`${q}: ${m.samplesUsed} samples over ${m.sampleBudget}`);
  }
  if (!w.events.length || worst === 0) throw Error(`${q}: nothing to measure (${w.events.length} events, ${worst} samples); open a scene with wildlife`);
  out[q] = {
    keys: w.events.map((e) => e.key),
    inspect: [w.samplesUsed, w.sampleBudget, w.animals, w.drawCalls],
    motion: { worstSamples: worst, budget: m.sampleBudget, animals: m.animals },
  };
}
return out;
