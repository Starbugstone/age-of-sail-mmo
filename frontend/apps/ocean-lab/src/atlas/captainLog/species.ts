import roster from '@shared/data/wildlife/species.json';

export const speciesNames = new Map(roster.species.map((s) => [s.id, s.name]));
