// The fixed shot list of the visual review (shots.json): types, validation and filters.
// Plain Node code with no app imports, so the Playwright runner of any checkout can load it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export type Preset = 'low' | 'medium' | 'high';
export type ParamValue = string | number;

/** A 1:1 rectangle of the capture shown on the sheet, in capture pixels. */
export interface Crop {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface ShotBase {
  readonly id: string;
  readonly title: string;
  /** What the shot is evidence for; a slice filters on these (`REVIEW_SUBJECT`). */
  readonly subjects: readonly string[];
  /** File in docs/concept-art/ the framing was taken from, when there is one. */
  readonly concept?: string;
  readonly crops: readonly Crop[];
}

/** Island fixture, opened with its test parameters (SKILL.md "URL parameters"). */
export interface LabShot extends ShotBase {
  readonly scene: 'lab';
  readonly params: Readonly<Record<string, ParamValue>>;
  readonly waypoint?: { readonly x: number; readonly z: number };
  /** Give the ship way and sail this long before the capture, so wake and bow wave exist. */
  readonly underWay?: { readonly speedKn: number; readonly seconds: number };
}

/** Solo Mediterranean game through its capture hook (apps/ocean-lab/src/atlas/captureShot.ts). */
export interface GameShot extends ShotBase {
  readonly scene: 'game';
  readonly params: Readonly<Record<string, ParamValue>>;
  /** Simulated seconds before the capture: the hull settles, way and wake build. */
  readonly step: number;
}

export type Shot = LabShot | GameShot;

export interface ShotList {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly presets: readonly Preset[];
  readonly subjects: readonly string[];
  readonly shots: readonly Shot[];
}

export const SHOTS_FILE = fileURLToPath(new URL('./shots.json', import.meta.url));
/** Sheets show a crop pair side by side at 1:1. */
export const MAX_CROP_WIDTH = 780;
const PRESETS: readonly Preset[] = ['low', 'medium', 'high'];

/** Everything wrong with a shot list, as sentences. Empty when it is usable. */
export function shotListProblems(list: ShotList): string[] {
  const problems: string[] = [];
  const { width, height } = list.viewport ?? { width: 0, height: 0 };
  if (!(width > 0 && height > 0)) problems.push('viewport needs a width and a height');
  if (!list.presets?.length || list.presets.some((p) => !PRESETS.includes(p)))
    problems.push(`presets must be chosen from ${PRESETS.join(', ')}`);
  const seen = new Set<string>();
  for (const shot of list.shots ?? []) {
    const at = `shot "${shot.id}"`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(shot.id ?? ''))
      problems.push(`${at}: the id must be lower-case words and dashes`);
    if (seen.has(shot.id)) problems.push(`${at}: the id is used twice`);
    seen.add(shot.id);
    if (!shot.title) problems.push(`${at}: needs a title`);
    if (!shot.subjects?.length) problems.push(`${at}: needs at least one subject`);
    for (const subject of shot.subjects ?? [])
      if (!list.subjects.includes(subject)) problems.push(`${at}: unknown subject "${subject}"`);
    if (!shot.crops?.length) problems.push(`${at}: needs at least one crop`);
    const names = new Set<string>();
    for (const crop of shot.crops ?? []) {
      const inside =
        [crop.x, crop.y, crop.w, crop.h].every(Number.isInteger) &&
        crop.x >= 0 &&
        crop.y >= 0 &&
        crop.w > 0 &&
        crop.h > 0 &&
        crop.x + crop.w <= width &&
        crop.y + crop.h <= height;
      if (!inside) problems.push(`${at}: crop "${crop.name}" is outside the ${width}×${height} capture`);
      if (crop.w > MAX_CROP_WIDTH) problems.push(`${at}: crop "${crop.name}" is wider than ${MAX_CROP_WIDTH} px`);
      if (!crop.name || names.has(crop.name)) problems.push(`${at}: crops need distinct names`);
      names.add(crop.name);
    }
    const params = shot.params ?? {};
    // The runner owns these: the preset comes from the run, and a capture is always a fixed frame.
    for (const reserved of ['quality', 'shot', 'mp'])
      if (reserved in params) problems.push(`${at}: "${reserved}" is set by the runner, not by the shot`);
    if (shot.scene === 'lab') {
      // Without these the fixture runs its forecast, its day cycle or today's regional draw.
      for (const pinned of ['paused', 't', 'hour', 'sea', 'windFrom', 'windKn', 'events', 'fishing'])
        if (!(pinned in params)) problems.push(`${at}: an island shot must pin "${pinned}"`);
      if (params.paused !== 1) problems.push(`${at}: an island shot must be paused`);
      if (shot.underWay && !(shot.underWay.speedKn > 0 && shot.underWay.seconds > 0 && shot.underWay.seconds <= 600))
        problems.push(`${at}: underWay needs a speed and 0 to 600 seconds`);
    } else if (shot.scene === 'game') {
      for (const pinned of ['pos', 'heading', 'utc', 't', 'zoom', 'orbit'])
        if (!(pinned in params)) problems.push(`${at}: a game shot must pin "${pinned}"`);
      if ('paused' in params) problems.push(`${at}: a game shot is always paused`);
      if (!(shot.step >= 0 && shot.step <= 600)) problems.push(`${at}: step must be 0 to 600 seconds`);
    } else problems.push(`${at}: scene must be "lab" or "game"`);
  }
  if (!seen.size) problems.push('the list has no shots');
  return problems;
}

/** Reads and checks a shot list; throws with every problem at once. */
export function loadShots(file = SHOTS_FILE): ShotList {
  const list = JSON.parse(readFileSync(file, 'utf8')) as ShotList;
  const problems = shotListProblems(list);
  if (problems.length) throw new Error(`${file} is not a usable shot list:\n  ${problems.join('\n  ')}`);
  return list;
}

const words = (value: string | undefined) =>
  (value ?? '')
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);

export interface Selection {
  /** `REVIEW_SHOTS`: comma-separated ids. */
  readonly ids?: string;
  /** `REVIEW_SUBJECT`: comma-separated subjects; a shot with any of them is kept. */
  readonly subject?: string;
  /** `REVIEW_SCENE`: `lab` or `game`. */
  readonly scene?: string;
  /** `REVIEW_PRESETS`: comma-separated presets, in place of the list's own. */
  readonly presets?: string;
}

/** The shots and presets a run covers. A name that matches nothing is an error, not an empty run. */
export function selectShots(list: ShotList, selection: Selection): { shots: Shot[]; presets: Preset[] } {
  const ids = words(selection.ids);
  const subjects = words(selection.subject);
  const scenes = words(selection.scene);
  const unknownIds = ids.filter((id) => !list.shots.some((shot) => shot.id === id));
  if (unknownIds.length) throw new Error(`REVIEW_SHOTS names no shot: ${unknownIds.join(', ')}`);
  const unknownSubjects = subjects.filter((subject) => !list.subjects.includes(subject));
  if (unknownSubjects.length)
    throw new Error(`REVIEW_SUBJECT must be chosen from ${list.subjects.join(', ')}: ${unknownSubjects.join(', ')}`);
  const unknownScenes = scenes.filter((scene) => scene !== 'lab' && scene !== 'game');
  if (unknownScenes.length) throw new Error(`REVIEW_SCENE must be lab or game: ${unknownScenes.join(', ')}`);
  const presets = (words(selection.presets) as Preset[]).length
    ? (words(selection.presets) as Preset[])
    : [...list.presets];
  const unknownPresets = presets.filter((preset) => !PRESETS.includes(preset));
  if (unknownPresets.length) throw new Error(`REVIEW_PRESETS must be chosen from ${PRESETS.join(', ')}`);
  const shots = list.shots.filter(
    (shot) =>
      (!ids.length || ids.includes(shot.id)) &&
      (!subjects.length || shot.subjects.some((subject) => subjects.includes(subject))) &&
      (!scenes.length || scenes.includes(shot.scene)),
  );
  if (!shots.length) throw new Error('the selection matches no shot');
  return { shots, presets };
}

/** Query string for a shot at a preset. The page reads nothing else about the shot. */
export function shotQuery(shot: Shot, preset: Preset): string {
  const search = new URLSearchParams();
  if (shot.scene === 'game') {
    search.set('shot', '1');
    search.set('paused', '1');
  }
  search.set('quality', preset);
  for (const [key, value] of Object.entries(shot.params)) search.set(key, String(value));
  return search.toString();
}
