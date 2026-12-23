import { portName } from '../captainLog/moments';
import { pointsOfInterest } from '../pointsOfInterest';
import { sketchOf } from '../captainLog/sketchOf';
import { landmarks } from '../town';
import { finds } from './storyData';

const places = new Map(pointsOfInterest.map((p) => [p.id, p]));
/** A named place by its own name, a great port by its landmark. */
export const sightName = (id: string) => places.get(id)?.name ?? landmarks[id]?.name ?? portName(id) ?? '';
export const sightSketch = (id: string): string => places.get(id)?.kind ?? sketchOf(landmarks[id]?.mesh ?? '');
export const sightAt = (id: string) => places.get(id)?.approach ?? null;
export const sightKind = { survey: 'Survey', find: 'Find', view: 'View', clue: 'Word' } as const;
export const sightOf = (id: string) => finds[id]!;
