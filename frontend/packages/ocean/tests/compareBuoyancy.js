// Run from frontend with node packages/ocean/tests/compareBuoyancy.js. CPU time covers solver.step only.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cpus, loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { createServer } from 'vite';
const here = new URL('.', import.meta.url);
const shared = fileURLToPath(new URL('../../../../shared', here));
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  resolve: {
    alias: { '@shared': shared, '@aos/contracts': fileURLToPath(new URL('../../contracts/src/index.ts', here)) },
  },
});
const json = async (path) => JSON.parse(await readFile(new URL(path, here), 'utf8'));
try {
  const { createBuoyancy, waterplane } = await server.ssrLoadModule('/packages/ocean/src/buoyancy.ts');
  const { MarineClimate } = await server.ssrLoadModule('/packages/ocean/src/weather.ts');
  const { PhaseAtlas } = await server.ssrLoadModule('/packages/ocean/src/dispersion.ts');
  const seed = 1805,
    dt = 1 / 30,
    steps = 900;
  const wind = { fromRad: 1.9, speedMs: 13 },
    waves = new MarineClimate({ seaState: 'storm', wind, timeOfDayHours: 16 }, seed).waves;
  const bounds = { minX: -128, maxX: 128, minZ: -128, maxZ: 128 },
    depthAt = (x, z) => 12 + 0.03 * x + 0.02 * z;
  const world = { bounds, elevationAt: (x, z) => -depthAt(x, z) };
  waves.depthAt = depthAt;
  waves.atlas = new PhaseAtlas(bounds, depthAt, 33);
  const cases = {};
  for (const id of ['lateen-coaster', 'hero-merchant', 'three-mast-trader']) {
    const hull = await json('../../../../shared/data/ships/' + id + '.json');
    const spec = await json('../../ships/src/specs/' + id + '.json');
    const waterline = [];
    // Independent validation across the hull interior, on and between exported stations.
    const stations = spec.buoyancyPoints.filter((p) => p.x > 0);
    for (let i = 0; i < stations.length - 1; i++)
      for (const u of [0.25, 0.75]) {
        const a = stations[i],
          b = stations[i + 1],
          z = a.z + (b.z - a.z) * u,
          width = a.x + (b.x - a.x) * u;
        for (const lateral of [-1, -0.33, 0.33, 1]) waterline.push({ x: lateral * width, z });
      }
    const route = Array.from({ length: steps }, (_, i) => {
      const t = 40 + i * dt,
        headingRad = 0.35 + i * dt * 0.05;
      return {
        t,
        input: {
          headingRad,
          pos: { x: 50 * (1 - Math.cos(headingRad)), z: 50 * Math.sin(headingRad) },
          speedMs: 2.5,
          loadFraction: 0.5,
          windHeelRad: 0,
          squatM: 0,
        },
      };
    });
    let calls = 0;
    const sampler = {
      heightAt(x, z, t) {
        calls++;
        return waves.heightAt(x, z, t);
      },
    };
    const results = {};
    function run(mode, score) {
      const solver = createBuoyancy(spec, sampler, hull, world);
      solver.setLayout(mode);
      calls = 0;
      const poses = new Array(steps);
      const start = process.cpuUsage();
      for (let i = 0; i < steps; i++) poses[i] = solver.step(dt, route[i].t, route[i].input);
      const elapsed = process.cpuUsage(start);
      const result = (results[mode] ??= { cpuUsPerPose: [] });
      if (score) result.cpuUsPerPose.push((elapsed.user + elapsed.system) / steps);
      assert.equal(calls, steps * (mode === 'tripod' ? 3 : 8));
      if (result.errorRmsM !== undefined) return;
      let error = 0,
        jitter = 0,
        count = 0;
      for (let i = 120; i < steps; i++) {
        const p = poses[i],
          s = Math.sin(p.headingRad),
          c = Math.cos(p.headingRad);
        const cr = Math.cos(p.rollRad),
          sr = Math.sin(p.rollRad),
          cp = Math.cos(p.pitchRad),
          sp = Math.sin(p.pitchRad);
        for (const q of waterline) {
          const x = q.x * cr,
            z = q.z * cp + q.x * sr * sp,
            y = p.heaveM + sp * q.z - q.x * sr * cp;
          error += (y - waves.heightAt(p.pos.x + c * x + s * z, p.pos.z + c * z - s * x, route[i].t)) ** 2;
        }
        for (const a of ['pitchRad', 'rollRad']) {
          jitter += ((((p[a] - 2 * poses[i - 1][a] + poses[i - 2][a]) / dt ** 2) * 180) / Math.PI) ** 2;
        }
        count++;
      }
      result.errorRmsM = Math.sqrt(error / (count * waterline.length));
      result.angularAccelerationRmsDegS2 = Math.sqrt(jitter / count);
      const coords = mode === 'tripod' ? hull.physics.tripodPoints : spec.buoyancyPoints;
      const i = 450,
        { t, input } = route[i],
        s = Math.sin(input.headingRad),
        c = Math.cos(input.headingRad);
      const heights = coords.map(
        (p) => waves.heightAt(input.pos.x + c * p.x + s * p.z, input.pos.z + c * p.z - s * p.x, t) - p.y,
      );
      const { rows } = waterplane(coords, spec.lengthM);
      const fitted = (key) => rows.reduce((sum, row, i) => sum + row[key] * heights[i], 0);
      result.sample = {
        t,
        coords,
        heights,
        target: { heave: fitted('h'), pitch: Math.atan(fitted('z')), roll: -Math.atan(fitted('x')) },
        pose: poses[i],
      };
      assert.ok(Number.isFinite(result.errorRmsM) && Number.isFinite(result.angularAccelerationRmsDegS2));
    }
    run('tripod', false);
    run('waterplane', false);
    for (let pair = 0; pair < 7; pair++)
      for (const mode of pair % 2 ? ['waterplane', 'tripod'] : ['tripod', 'waterplane']) run(mode, true);
    cases[id] = { massKg: hull.massEmptyKg + 0.5 * hull.cargoCapacityKg, cg: { x: 0, y: 0, z: 0 }, ...results };
  }
  process.stdout.write(
    JSON.stringify(
      {
        node: process.version,
        cpu: cpus()[0]?.model,
        loadAverage: loadavg(),
        seed,
        dt,
        steps,
        comparedFrames: steps - 120,
        cases,
      },
      null,
      2,
    ) + '\n',
  );
} finally {
  await server.close();
}
