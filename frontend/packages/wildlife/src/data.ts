import type {
  Vec2,
  WildlifeHabitatGrid,
  WildlifePlacement,
  WildlifeRegionData,
  WildlifeSpeciesDefinition,
  WildlifeSpeciesTable,
} from '@aos/contracts';

export interface Choice {
  species: WildlifeSpeciesDefinition;
  weight: number;
  placements: WildlifePlacement[];
}

export interface Source {
  id: string;
  layer: 'cell' | 'site' | 'zone';
  chance: number;
  choices: Choice[];
}

const validId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function uniqueIds(entries: readonly { id: string }[]) {
  if (entries.some((s) => !validId.test(s.id)) || new Set(entries.map((s) => s.id)).size !== entries.length)
    throw new RangeError('Invalid or duplicate wildlife identifier');
}
function positive(n: number) {
  return Number.isSafeInteger(n) && n > 0;
}
export function threshold(chance: number) {
  if (!Number.isFinite(chance) || chance < 0 || chance > 1) throw new RangeError('Wildlife chance out of bounds');
  return Math.round(chance * 10000);
}
export function gridCell(grid: WildlifeHabitatGrid, p: Vec2) {
  const x = Math.floor((p.x - grid.origin.x) / grid.cellSizeM),
    z = Math.floor((p.z - grid.origin.z) / grid.cellSizeM);
  return x < 0 || x >= grid.columns || z < 0 || z >= grid.rows ? -1 : z * grid.columns + x;
}

/** Built once per published revision. Only the indexed sources intersecting a query box are evaluated. */
export function prepareWildlife(
  region: WildlifeRegionData,
  table: WildlifeSpeciesTable,
  grid: WildlifeHabitatGrid,
  activeFromUtcSec = -Infinity,
) {
  const params = region.schedule;
  if (
    !validId.test(region.regionId) ||
    !positive(region.revision) ||
    !Number.isSafeInteger(region.seed) ||
    region.regionId !== grid.regionId ||
    region.revision !== grid.revision ||
    grid.cellSizeM !== 1000 ||
    params.cellSizeM !== grid.cellSizeM ||
    !positive(grid.rows) ||
    !positive(grid.columns) ||
    grid.cells.length !== grid.rows * grid.columns ||
    params.windowSec !== 600 ||
    params.zoneBlockSec !== 1800 ||
    params.zoneSizeM !== 8000 ||
    params.repeatCooldownWindows !== 2 ||
    params.spillSec !== 300 ||
    !(params.clearVisibilityM > 0) ||
    !(activeFromUtcSec === -Infinity || (Number.isSafeInteger(activeFromUtcSec) && activeFromUtcSec % 1800 === 0))
  )
    throw new RangeError('Invalid region grid, window or activation boundary');
  for (const chance of [
    ...Object.values(params.cellChance),
    params.zoneChance,
    params.factors.night,
    params.factors.rough,
  ])
    threshold(chance);
  if (!Number.isSafeInteger(grid.origin.x) || !Number.isSafeInteger(grid.origin.z) || !positive(params.leaveFadeSec))
    throw new RangeError('Invalid wildlife geometry or departure duration');
  uniqueIds(table.species);
  uniqueIds(region.sites);
  uniqueIds(region.lanes);
  const definitions = new Map(table.species.map((s) => [s.id, s]));
  const sites = new Map(region.sites.map((s) => [s.id, s]));
  const lanes = new Set(region.lanes.map((l) => l.id));
  for (const s of table.species) {
    if (
      !positive(s.group.min) ||
      !positive(s.group.max) ||
      s.group.min > s.group.max ||
      !positive(Math.round(s.weight * 10000)) ||
      (s.durationSec &&
        (!positive(s.durationSec.min) || !positive(s.durationSec.max) || s.durationSec.min > s.durationSec.max)) ||
      !(s.sightingRadiusM > 0 && s.sightingRadiusM <= 3000)
    )
      throw new RangeError('Invalid species ' + s.id);
  }
  for (const s of region.sites) {
    if (gridCell(grid, s.pos) < 0 || s.species.some((e) => !definitions.has(e.speciesId)))
      throw new RangeError('Invalid site ' + s.id);
  }
  const sources = new Map<string, Source>();
  const byCell = Array.from({ length: grid.cells.length }, () => new Set<Source>());
  for (const p of grid.anchors) {
    const species = definitions.get(p.speciesId);
    if (
      !species ||
      (p.siteId !== undefined && !sites.has(p.siteId)) ||
      gridCell(grid, p) !== p.cell ||
      p.cell < 0 ||
      !species.habitats.includes(p.habitat) ||
      !Number.isSafeInteger(p.x) ||
      !Number.isSafeInteger(p.z) ||
      !Number.isSafeInteger(p.depthM) ||
      (p.to &&
        (!Number.isSafeInteger(p.to.x) ||
          !Number.isSafeInteger(p.to.z) ||
          gridCell(grid, p.to) < 0 ||
          !p.laneId ||
          !lanes.has(p.laneId)))
    )
      throw new RangeError('Invalid wildlife placement');
    if (region.excludedSpecies?.includes(species.id)) continue;
    const site = p.siteId === undefined ? undefined : sites.get(p.siteId);
    const layer = site ? 'site' : species.layer;
    if (layer !== 'site' && layer !== 'zone' && layer !== 'cell') continue;
    let id = String(p.cell),
      chance = params.cellChance[grid.cells[p.cell] ?? p.habitat] ?? params.cellChance[p.habitat] ?? 0;
    if (layer === 'site') {
      const entry = site?.species.find((s) => s.speciesId === species.id);
      if (!entry || !site) throw new RangeError('Missing authored wildlife site');
      id = site.id + '/' + species.id;
      chance = entry.chance;
    } else if (layer === 'zone') {
      const col = Math.floor((p.x - grid.origin.x) / params.zoneSizeM),
        row = Math.floor((p.z - grid.origin.z) / params.zoneSizeM);
      id = String(row * Math.ceil((grid.columns * grid.cellSizeM) / params.zoneSizeM) + col);
      chance = params.zoneChance;
    }
    const key = layer + '/' + id;
    let source = sources.get(key);
    if (!source) {
      source = { id, layer, chance: threshold(chance), choices: [] };
      sources.set(key, source);
    }
    let choice = source.choices.find((c) => c.species.id === species.id);
    if (!choice) {
      choice = { species, weight: Math.round(species.weight * 10000), placements: [] };
      source.choices.push(choice);
    }
    choice.placements.push(p);
    const end = gridCell(grid, p.to ?? p);
    const x0 = p.cell % grid.columns,
      x1 = end % grid.columns,
      z0 = Math.floor(p.cell / grid.columns),
      z1 = Math.floor(end / grid.columns);
    for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++)
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) byCell[z * grid.columns + x]!.add(source);
  }
  for (const s of sources.values()) {
    if (s.choices.length > 64 || s.choices.reduce((sum, c) => sum + c.weight, 0) > 2 ** 32)
      throw new RangeError('Excess wildlife choices at source ' + s.id);
    s.choices.sort((a, b) => (a.species.id < b.species.id ? -1 : 1));
  }
  if (byCell.some((c) => c.size > 64)) throw new RangeError('Excess wildlife sources in interest cell');
  return { region, grid, byCell, activeFromUtcSec, definitions };
}
export type WildlifeData = ReturnType<typeof prepareWildlife>;
