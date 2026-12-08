import { scheduleHash, wildlifePosition, type Vec2, type WildlifeEvent, type WildlifeTrack } from '@aos/contracts';
import { threshold, type Source, type WildlifeData } from './data';
import { weatherIndex, type WildlifeCalendar, type WildlifeWeather } from './weather';

function candidate(
  data: WildlifeData,
  source: Source,
  window: number,
  history: readonly WildlifeWeather[],
  calendar: WildlifeCalendar,
) {
  const { region } = data,
    params = region.schedule;
  const width = source.layer === 'zone' ? params.zoneBlockSec : params.windowSec;
  const open = window * width;
  if (open < data.activeFromUtcSec) return;
  const revision = weatherIndex(history, open);
  if (revision < 0) throw new RangeError('Incomplete wildlife weather history');
  const weather = history[revision]!;
  const key = `${region.regionId}/${region.revision}/${region.seed}/${source.layer}/${source.id}/${window}`;
  const draw = (n: number) => scheduleHash(key + '/' + n);
  const commonSite = source.layer === 'site' && source.choices[0]?.species.tier === 'common';
  const start = commonSite ? open : open + (draw(0) % width),
    { dayPhase, season } = calendar(start);
  let chance = source.chance;
  if (source.layer !== 'zone') {
    if (dayPhase === 'night') chance = Math.floor((chance * threshold(params.factors.night)) / 10000);
    if (weather.seaState === 'rough') chance = Math.floor((chance * threshold(params.factors.rough)) / 10000);
  }
  if (draw(1) % 10000 >= chance) return;
  const choices = source.choices.filter(
    ({ species: { when } }) =>
      when.seaStates.includes(weather.seaState) && when.seasons.includes(season) && when.dayPhases.includes(dayPhase),
  );
  if (!choices.length) return;
  let roll = draw(2) % choices.reduce((sum, c) => sum + c.weight, 0);
  const choice = choices.find((c) => (roll -= c.weight) < 0);
  if (!choice) return;
  const { species, placements } = choice;
  const p = placements[draw(3) % placements.length]!;
  const count = species.group.min + (draw(4) % (species.group.max - species.group.min + 1));
  const d = species.durationSec;
  const duration = d ? d.min + (draw(5) % (d.max - d.min + 1)) : width;
  const end = commonSite ? open + width : Math.min(start + duration, open + width + params.spillSec);
  const direction = draw(6) % 2 === 0 ? 1 : -1;
  let track: WildlifeTrack = { kind: 'loiter', centre: { x: p.x, z: p.z }, radiusM: 0, periodSec: 0 };
  if (p.to && p.laneId) {
    const length = Math.hypot(p.to.x - p.x, p.to.z - p.z);
    track = {
      kind: 'lane',
      laneId: p.laneId,
      from: { x: p.x, z: p.z },
      to: p.to,
      startM: direction === 1 ? 0 : length,
      direction,
      speedMs: length / (end - start),
    };
  }
  const event: WildlifeEvent = {
    key,
    speciesId: species.id,
    layer: source.layer,
    startUtcSec: start,
    endUtcSec: end,
    count,
    track,
    ...(p.siteId ? { siteId: p.siteId } : {}),
  };
  return { event, species, revision };
}

export function wildlifeEvents(
  data: WildlifeData,
  history: readonly WildlifeWeather[],
  calendar: WildlifeCalendar,
  utc: number,
  centre: Vec2,
  radiusM = 3000,
): WildlifeEvent[] {
  if (
    !Number.isSafeInteger(Math.floor(utc)) ||
    history.length > 7201 ||
    !Number.isFinite(centre.x) ||
    !Number.isFinite(centre.z) ||
    !(radiusM >= 0 && radiusM <= 3000)
  )
    throw new RangeError('Invalid wildlife interest query');
  const { grid, region } = data;
  const latest = weatherIndex(history, utc),
    current = history[latest];
  if (!current) throw new RangeError('Missing wildlife weather history');
  const sources = new Set<Source>();
  const x0 = Math.max(0, Math.floor((centre.x - radiusM - grid.origin.x) / grid.cellSizeM));
  const z0 = Math.max(0, Math.floor((centre.z - radiusM - grid.origin.z) / grid.cellSizeM));
  const x1 = Math.min(grid.columns - 1, Math.floor((centre.x + radiusM - grid.origin.x) / grid.cellSizeM));
  const z1 = Math.min(grid.rows - 1, Math.floor((centre.z + radiusM - grid.origin.z) / grid.cellSizeM));
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++) for (const s of data.byCell[z * grid.columns + x]!) sources.add(s);
  const events: WildlifeEvent[] = [],
    pos = { x: 0, z: 0, headingRad: 0 };
  for (const s of sources) {
    const width = s.layer === 'zone' ? region.schedule.zoneBlockSec : region.schedule.windowSec;
    const win = Math.floor(utc / width);
    for (let w = win - 1; w <= win; w++) {
      const raw = candidate(data, s, w, history, calendar);
      if (!raw) continue;
      const { event, species } = raw;
      if (utc < event.startUtcSec || utc >= event.endUtcSec) continue;
      wildlifePosition(event, utc, pos);
      const range = Math.min(
        radiusM,
        species.sightingRadiusM * Math.min(1, current.visibilityM / region.schedule.clearVisibilityM),
      );
      if (Math.hypot(centre.x - pos.x, centre.z - pos.z) > range) continue;
      let leavesAt: number | undefined;
      for (let i = raw.revision + 1; i <= latest; i++) {
        const change = history[i]!;
        if (!species.when.seaStates.includes(change.seaState)) {
          leavesAt = change.effectiveUtcSec;
          break;
        }
      }
      if (leavesAt !== undefined && (leavesAt <= event.startUtcSec || utc >= leavesAt + region.schedule.leaveFadeSec))
        continue;
      if (
        species.tier !== 'common' &&
        [1, 2].some((n) => candidate(data, s, w - n, history, calendar)?.species.id === species.id)
      )
        continue;
      events.push(
        leavesAt === undefined
          ? event
          : {
              ...event,
              leavesAtUtcSec: leavesAt,
              endUtcSec: Math.min(event.endUtcSec, leavesAt + region.schedule.leaveFadeSec),
            },
      );
    }
  }
  return events.sort((a, b) => (a.key < b.key ? -1 : 1));
}
