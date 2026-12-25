import { coastalDem, type ElevationAt } from './coastalDem';
import { smooth, type Vec2 } from '@aos/contracts';
import { PhaseAtlas } from '@aos/ocean/dispersion';
import { coastalMesh, nearElevation, radius, step } from './coastalMesh';
import { farTown, type FarTown } from './farTown';
import { distance, loadCoast, ports } from './geography';
import { pointsOfInterest } from './pointsOfInterest';
import { landForm } from './coastalForm';
import { drawShoreLife, lifeRoom, shoreLife } from './coastalLife';
import { relief, loadGrid, shoreAround, surveyLand, surveyor, type Terrain } from './relief';
import { createSettlements } from './settlement';
import type { Plan } from './town';
import type { Trouble } from './crisis/crisisRules';
import { quayM, townArt } from './townArt';
import type { PackedMasonry } from '../port/masonry';
import { buffers } from './transfer';
import { drawSettlement, footing, placeRadius, sight, type SettlementMeshes } from './settlementArt';
import { soundBed, waterImages, type Bed, type WaterImages } from './waterImages';

/** The land around the captain and everything built on it, in one message. */
export interface CoastTile extends Terrain {
  /** How the swell bends and slows over this seabed, for the ocean. */
  swell: Float32Array;
  town: SettlementMeshes;
  /** Ruins, huts, jetties, goats and driftwood (coastalLife.ts). */
  life: PackedMasonry;
  farTowns: FarTown[];
  images: WaterImages & Bed;
}

/** Normals, gullies and woods out to the horizon (coastalForm.ts). Follows its tile, which can
 * already be drawn without it. */
export interface CoastForm {
  center: Vec2;
  form: Uint8Array;
}

/** The full waterfront of one port, for the scene to stand on its quay. */
export interface TownModel {
  id: string;
  art: ReturnType<typeof townArt>;
}
export type TerrainRequest = { center: Vec2; base: string; trouble?: Trouble } | { townId: string; plan: Plan };

/** Metres at which the quays of a distant port still show. */
const farQuay = 7000;

/** Piers and moored ships break the sea in front of a port's quay. Surf runs free again at `openM`. */
const berth = { calmM: 60, openM: 170, least: 0.25 };
const berthSurf = (m: number) => {
  const t = Math.min(1, Math.max(0, (m - berth.calmM) / (berth.openM - berth.calmM)));
  return berth.least + (1 - berth.least) * t * t * (3 - 2 * t);
};

/** Moles, moored ships and the holding ground of a port keep the swell out. The open sea is back at `openM`. */
const roads = { calmM: 420, openM: 1250 };
const harbourCalm = (m: number) => {
  return smooth((roads.openM - m) / (roads.openM - roads.calmM));
};

let dem: ElevationAt | undefined;
const form = landForm();
const world = Promise.all([loadGrid(), loadCoast()])
  .then(([grid, coast]) => {
    const land = surveyLand(coast, grid, () => dem);
    const lights = pointsOfInterest.filter((p) => p.kind === 'lighthouse');
    return {
      grid,
      coast,
      land,
      life: shoreLife(land, shoreAround(coast)),
      settlements: createSettlements(
        land,
        lights.map((p) => p.pos),
      ),
    };
  })
  .catch(() => null);

self.onmessage = async ({ data }: MessageEvent<TerrainRequest>) => {
  if ('townId' in data) {
    const model: TownModel = { id: data.townId, art: townArt(data.plan, 'sea') };
    self.postMessage(model, { transfer: buffers(model) });
    return;
  }
  const { center, base, trouble } = data;
  const [ready, heights] = await Promise.all([world, coastalDem(center, base)]);
  if (!ready) {
    self.postMessage(null);
    return;
  }
  dem = heights;
  const { grid, coast, land, life, settlements } = ready;
  const places = pointsOfInterest
    .filter((p) => distance(p.pos, center) < 21000)
    .map((place) => ({ place, at: footing(land, place) }));
  const plan = settlements.around(
    center,
    sight.far,
    places.map(({ place, at }) => ({ ...at, r: placeRadius({ ...place, size: at.size }) })),
  );
  const finds = life.around(center, plan);
  plan.buildings.push(...life.homes(finds));
  plan.taken = [...plan.taken, ...lifeRoom(finds)];
  const tile = relief(center, coast, grid, dem, plan);
  const mesh = coastalMesh();
  const surface = (x: number, z: number) => mesh.surface(tile.positions, x, z);
  const town = drawSettlement(plan, places, tile, surface, trouble);
  const farTowns = ports.filter((p) => distance(p, center) < farQuay).map((p) => farTown(p.town));
  const patch = { minX: 0, minZ: 0, maxX: 2 * radius, maxZ: 2 * radius };
  const berths = ports
    .filter((p) => distance(p, center) < radius * Math.SQRT2 + roads.openM)
    .map((p) => ({ x: p.x - center.x + radius, z: p.z - center.z + radius }));
  const calmAt = (x: number, z: number) =>
    berths.reduce((calmest, p) => Math.max(calmest, harbourCalm(Math.hypot(x - p.x, z - p.z))), 0);
  const swell = new PhaseAtlas(
    patch,
    (x, z) => -nearElevation(tile.heights, x / step, z / step),
    undefined,
    undefined,
    (x, z) =>
      berths.reduce((least, p) => Math.min(least, berthSurf(Math.hypot(x - p.x, z - p.z))), 1) *
      (1 - 0.8 * calmAt(x, z)),
    calmAt,
  ).data;
  const standing = town.blocks.filter(({ near }) => near).map(({ data }) => ({ walls: data }));
  const waterfronts = farTowns.map(({ id, walls }) => {
    const { x, z, headingRad } = ports.find((p) => p.town.id === id)!;
    return { walls, at: { x: x - center.x, z: z - center.z, headingRad, y: quayM } };
  });
  // The strips of a far port lie outside the inner square, so ask the whole mesh.
  const depthAt = (x: number, z: number) => -surface(x, z);
  const images = {
    ...waterImages(
      [...standing, ...waterfronts],
      town.lamps,
      depthAt,
      (x, z) => calmAt(x + radius, z + radius),
      center,
    ),
    ...soundBed(depthAt),
  };
  const message: CoastTile = {
    ...tile,
    town,
    life: drawShoreLife(finds, center, land, surface),
    farTowns,
    images,
    swell,
  };
  self.postMessage(message, { transfer: buffers(message) });
  const shape: CoastForm = { center, form: form(center, surveyor(center, coast, grid, heights), coast) };
  self.postMessage(shape, { transfer: [shape.form.buffer as ArrayBuffer] });
};
