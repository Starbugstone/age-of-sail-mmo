// php tools/economy/food-balance.php --voyages | node tools/economy/relief-voyages.mjs
// Use the captain's actual ETA model along surveyed two-port lanes in both directions.
import { readFileSync } from 'node:fs';
import { loadSchedule } from '../wildlife/load-schedule.mjs';

const read = (path) => JSON.parse(readFileSync(new URL('../../shared/data/' + path, import.meta.url), 'utf8'));
const { routes } = read('world/mediterranean/shipping.json');
const { towns } = read('world/mediterranean/atlas.json');
const { tickSeconds } = read('economy/coastal-markets.json');
const { food, radiusKm } = read('economy/rumours.json');
const { arrivalTimes } = await loadSchedule('/apps/ocean-lab/src/atlas/arrival.ts');
const { end, windows, urgent } = JSON.parse(readFileSync(0, 'utf8'));
const hungry = new Map(Object.entries(windows).map(([port, ticks]) => [port, new Set(ticks)]));
const graph = new Map(towns.map(({ id }) => [id, []]));
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
for (const route of routes) {
  if (route.stops) continue;
  const path = route.line.map(([x, z]) => ({ x, z }));
  const metres = path.slice(1).reduce((sum, p, i) => sum + distance(path[i], p), 0);
  graph.get(route.a).push({ to: route.b, path, metres });
  graph.get(route.b).push({ to: route.a, path: path.toReversed(), metres });
}

// Shortest distance via charted lanes, including detours. Pass intermediate ports without stopping.
function pathsFrom(hub) {
  const best = new Map([[hub.id, { metres: 0, path: [hub.approach] }]]);
  const pending = new Set([hub.id]);
  while (pending.size) {
    let next;
    for (const id of pending) if (next === undefined || best.get(id).metres < best.get(next).metres) next = id;
    pending.delete(next);
    const from = best.get(next);
    for (const edge of graph.get(next)) {
      const metres = from.metres + edge.metres;
      if (metres >= (best.get(edge.to)?.metres ?? Infinity)) continue;
      best.set(edge.to, { metres, path: from.path.concat(edge.path.slice(1)) });
      pending.add(edge.to);
    }
  }
  return best;
}
const trips = [];
for (const hub of towns.filter((t) => t.rank === 1)) {
  const paths = pathsFrom(hub);
  for (const town of towns) {
    if (!hungry.has(town.id) || !paths.has(town.id) || distance(hub.pos, town.pos) > food.harbourKm * 1000) continue;
    const severe = new Set(urgent[town.id]);
    const local = distance(hub.pos, town.pos) <= radiusKm * 1000;
    if (local || severe.size) trips.push({ ticks: hungry.get(town.id), severe, local, path: paths.get(town.id).path });
  }
}
for (const wind of ['beam', 'head']) {
  const times = [];
  let eligible = 0,
    onArrival = 0,
    inTime = 0,
    inTimeHits = 0;
  for (const { ticks, path, severe, local } of trips) {
    const [pos, ...legs] = path;
    const to = legs.at(-1);
    const course = Math.atan2(to.x - pos.x, to.z - pos.z);
    const passage = {
      pos,
      headingRad: course,
      speed: 0,
      windSpeedMs: 6.5,
      windFromRad: course + (wind === 'beam' ? Math.PI / 2 : 0),
      seaState: 'breeze',
      loadFraction: 0.5,
    };
    const seconds = arrivalTimes(passage, legs).at(-1);
    times.push(seconds);
    // Leave on each observed half hour. Compare with the last sampled board at arrival.
    for (const tick of ticks) {
      if (!local && !severe.has(tick)) continue;
      const at = tick + Math.floor(seconds / tickSeconds);
      if (at >= end) continue;
      eligible++;
      if (ticks.has(at)) onArrival++;
      const hours = severe.has(tick) ? food.urgentHours : food.hours;
      if (seconds < hours * 3600) {
        inTime++;
        if (ticks.has(at)) inTimeHits++;
      }
    }
  }
  times.sort((a, b) => a - b);
  console.log({
    wind,
    routes: times.length,
    medianMinutes: Math.round(times[Math.floor(times.length / 2)] / 60),
    eligible,
    onArrival,
    percent: Math.round((1000 * onArrival) / eligible) / 10,
    inTime,
    inTimeHits,
    inTimePercent: Math.round((1000 * inTimeHits) / inTime) / 10,
  });
}
