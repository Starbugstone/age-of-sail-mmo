// Each row replays 48 solar hours on a repeated sailing track. Rates count distinct encountered
// groups; a sighting is counted once even if the ship leaves and re-enters its range.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadSchedule } from './load-schedule.mjs';
const m = await loadSchedule(),
  data = m.loadLabWildlife();
const presets = JSON.parse(readFileSync(new URL('../../shared/data/ocean/weather.json', import.meta.url))).presets;
const routes = [
  {
    id: 'outer-shelf',
    points: [
      [-3400, -2400],
      [-1000, -2500],
      [1500, -2300],
      [3500, -2600],
    ],
  },
  {
    id: 'coastal-passage',
    points: [
      [-2850, 330],
      [-1800, 210],
      [-700, -160],
      [-290, -300],
      [400, -150],
      [900, -300],
      [1500, -200],
      [2300, 150],
      [3020, 555],
    ],
  },
  {
    id: 'cave-approach',
    points: [
      [1050, -310],
      [1170, -170],
      [1240, -130],
      [1300, -225],
      [1470, -280],
    ],
  },
];
const hours = 48,
  seconds = hours * 3600,
  stepSec = 20,
  speedMs = 3;
const round = (n) => Math.round(n * 100) / 100;
function position(points, d) {
  const lengths = points.slice(1).map(([x, z], i) => Math.hypot(x - points[i][0], z - points[i][1]));
  const length = lengths.reduce((a, b) => a + b, 0);
  let local = d % (2 * length);
  if (local > length) local = 2 * length - local;
  for (let i = 0; i < lengths.length; i++) {
    if (local <= lengths[i] || i === lengths.length - 1) {
      const f = local / lengths[i];
      return {
        x: points[i][0] + (points[i + 1][0] - points[i][0]) * f,
        z: points[i][1] + (points[i + 1][1] - points[i][1]) * f,
      };
    }
    local -= lengths[i];
  }
}
function distances(pos, p) {
  const dx = (p.to?.x ?? p.x) - p.x,
    dz = (p.to?.z ?? p.z) - p.z;
  const u = Math.max(0, Math.min(1, ((pos.x - p.x) * dx + (pos.z - p.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(pos.x - p.x - u * dx, pos.z - p.z - u * dz);
}
const rows = [];
for (const route of routes) {
  // Geometry is identical in each weather replay. Visibility and species eligibility are applied below.
  const positions = Array.from({ length: seconds / stepSec }, (_, i) => position(route.points, i * stepSec * speedMs));
  const range = positions.map((pos) => {
    const nearest = new Map();
    for (const p of data.grid.anchors)
      nearest.set(p.speciesId, Math.min(nearest.get(p.speciesId) ?? Infinity, distances(pos, p)));
    return [...nearest].map(([id, d]) => ({ s: data.definitions.get(id), d }));
  });
  for (const season of ['spring', 'summer', 'autumn', 'winter'])
    for (const seaState of Object.keys(presets)) {
      const vis = presets[seaState].visibilityM,
        history = [{ effectiveUtcSec: -10000, seaState, visibilityM: vis }];
      const calendar = (t) => ({ dayPhase: m.dayPhaseAt(t / 3600), season });
      const seen = new Set(),
        notice = m.createWildlifeNotices(),
        stamps = [],
        counts = { occasional: 0, rare: 0 },
        eligible = { occasional: 0, rare: 0 };
      let maxSimultaneous = 0,
        notices = 0,
        minRareGap = null,
        previousRare = null,
        closePairs = 0;
      for (let i = 0; i < positions.length; i++) {
        const utc = i * stepSec,
          phase = calendar(utc).dayPhase;
        for (const tier of ['occasional', 'rare'])
          if (
            range[i].some(
              ({ s, d }) =>
                s.tier === tier &&
                d <= s.sightingRadiusM * Math.min(1, vis / 5000) &&
                s.when.seasons.includes(season) &&
                s.when.seaStates.includes(seaState) &&
                s.when.dayPhases.includes(phase),
            )
          )
            eligible[tier] += stepSec;
        const events = m
          .wildlifeEvents(data, history, calendar, utc, positions[i])
          .filter((e) => data.definitions.get(e.speciesId).tier !== 'common');
        maxSimultaneous = Math.max(maxSimultaneous, events.length);
        for (const e of events)
          if (!seen.has(e.key)) {
            seen.add(e.key);
            const tier = data.definitions.get(e.speciesId).tier;
            counts[tier]++;
            if (stamps.length && utc - stamps.at(-1) < 1200) closePairs++;
            stamps.push(utc);
            if (notice(e.speciesId, tier, utc)) {
              notices++;
              if (tier === 'rare') {
                if (previousRare !== null) minRareGap = Math.min(minRareGap ?? Infinity, utc - previousRare);
                previousRare = utc;
              }
            }
          }
      }
      const gaps = [...stamps, seconds].map((t, i) => t - (i ? stamps[i - 1] : 0)).sort((a, b) => a - b);
      rows.push({
        route: route.id,
        season,
        seaState,
        encounters: counts,
        eligibleHours: [round(eligible.occasional / 3600), round(eligible.rare / 3600)],
        perSailingHour: [round(counts.occasional / hours), round(counts.rare / hours)],
        perEligibleHour: ['occasional', 'rare'].map((k) =>
          eligible[k] ? round((counts[k] * 3600) / eligible[k]) : null,
        ),
        medianQuietMin: round(gaps[Math.floor(gaps.length / 2)] / 60),
        longestQuietMin: round(gaps.at(-1) / 60),
        pairsWithin20Min: closePairs,
        maxSimultaneous,
        notices,
        minRareNoticeGapSec: minRareGap,
      });
    }
}
writeFileSync(
  new URL('../../docs/provenance/wildlife-rates.json', import.meta.url),
  JSON.stringify(
    {
      revision: data.region.revision,
      seed: data.region.seed,
      hoursPerRun: hours,
      stepSec,
      speedMs,
      routes,
      rateColumns: ['occasional', 'rare'],
      rows,
    },
    null,
    2,
  ) + '\n',
);
