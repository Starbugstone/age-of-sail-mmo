import type { ChartData } from '@aos/contracts';
import { harbourLayouts, portPlaces } from './harbourLayout';
import { ElevationField, type Region } from './field';

const root = '../../../../shared/data/world/';
const assets = import.meta.glob<string>('../../../../shared/data/world/*/{manifest.json,chart.json,*.bin}', {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
});

export async function loadRegion(id: string) {
  async function file(name: string) {
    const url = assets[root + id + '/' + name];
    if (!url) throw new Error(`Unknown region file ${id}/${name}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Loading ${id}/${name} failed (${response.status})`);
    return response;
  }
  const region = (await (await file('manifest.json')).json()) as Region;
  if (region.regionId !== id) throw new Error('Region id differs from its manifest');
  const [tileResponse, chartResponse] = await Promise.all([file(region.tiles), file(region.chart)]);
  if (!tileResponse.body) throw new Error('Missing elevation tiles');
  const bytes = await new Response(tileResponse.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const contours = (await chartResponse.json()) as Pick<ChartData, 'coastlines' | 'shallows' | 'relief'>;
  const field = new ElevationField(region, bytes);
  const layouts = harbourLayouts(id, field);
  const chart = {
    ...contours,
    regionId: id,
    bounds: region.bounds,
    places: [...region.places, ...portPlaces(layouts)],
  };
  return { field, layouts, chart };
}
