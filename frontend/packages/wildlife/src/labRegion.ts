import type { WildlifeHabitatGrid, WildlifeRegionData, WildlifeSpeciesTable } from '@aos/contracts';
import region from '@shared/data/wildlife/lab-region.json';
import grid from '@shared/data/wildlife/lab-region-habitats.json';
import species from '@shared/data/wildlife/species.json';
import { prepareWildlife } from './data';

export function loadLabWildlife() {
  return prepareWildlife(region as WildlifeRegionData, species as WildlifeSpeciesTable, grid as WildlifeHabitatGrid);
}
