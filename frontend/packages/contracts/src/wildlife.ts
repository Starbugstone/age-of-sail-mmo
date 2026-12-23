/**
 * Wildlife and points of interest: data definitions, the schedule's output and the future journal claim.
 * Type-only and renderer-free, so the future PHP port can mirror them. Design and rationale: docs/wildlife.md.
 * Every number in the data is a tuning default. Units follow model.ts (metres, seconds, radians).
 */
import type { SeaStateId, Vec2 } from './model';

export type WildlifeHabitat = 'open-sea' | 'coast' | 'reef' | 'harbour' | 'shore-land';
export type WildlifeTier = 'common' | 'occasional' | 'rare';
export type WildlifeRole = 'ambient' | 'point-of-interest' | 'fishing-cue';
/**
 * Which part of the schedule decides presence. `ambient` and `flourish` are client-side presentation;
 * `cell`, `site` and `zone` are the shared deterministic schedule that every client computes alike.
 */
export type WildlifeLayer = 'ambient' | 'flourish' | 'cell' | 'site' | 'zone';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/** From local solar hours: dawn 5–7, day 7–18, dusk 18–20, night 20–5 (tuning defaults). */
export type DayPhase = 'dawn' | 'day' | 'dusk' | 'night';

/** The vocabulary the view animates. A species lists the ones it uses. */
export type WildlifeBehaviour =
  | 'travel'
  | 'porpoise'
  | 'leap'
  | 'bow-ride'
  | 'bask'
  | 'blow'
  | 'breach'
  | 'fluke-dive'
  | 'fin-circle'
  | 'boil'
  | 'skitter'
  | 'skim'
  | 'raft'
  | 'plunge-dive'
  | 'hover'
  | 'soar'
  | 'follow-ship'
  | 'perch'
  | 'wing-dry'
  | 'wade'
  | 'flush'
  | 'graze'
  | 'haul-out'
  | 'glow'
  | 'call';

export interface WildlifeConditionRule {
  readonly seasons: readonly Season[];
  readonly dayPhases: readonly DayPhase[];
  /** Sea states in which the species shows. No bird lists 'storm'. */
  readonly seaStates: readonly SeaStateId[];
}

export interface WildlifeLandRule {
  readonly minElevationM: number;
  readonly maxElevationM: number;
  /** Rise over run, as in the world's vegetation placement. */
  readonly maxSlope: number;
}

export interface WildlifeSpeciesDefinition {
  readonly id: string;
  /** Display name for log lines and the journal. */
  readonly name: string;
  readonly habitats: readonly WildlifeHabitat[];
  readonly role: WildlifeRole;
  readonly tier: WildlifeTier;
  readonly layer: WildlifeLayer;
  /** Scheduled group size, inclusive. The view may draw fewer on lower presets; text uses this count. */
  readonly group: { readonly min: number; readonly max: number };
  readonly behaviours: readonly WildlifeBehaviour[];
  readonly when: WildlifeConditionRule;
  /** Relative weight among species eligible for the same cell or zone draw. */
  readonly weight: number;
  /** Distance at which a captain notices the group in clear weather; shorter visibility scales it down. */
  readonly sightingRadiusM: number;
  /** Minimum water depth for swimmers, positive metres. */
  readonly minDepthM?: number;
  /** Placement rule for land animals. */
  readonly land?: WildlifeLandRule;
  /** Event length for scheduled layers, seconds, inclusive. */
  readonly durationSec?: { readonly min: number; readonly max: number };
  /** Whether a sighting can enter the captain's journal once the server verifies claims. */
  readonly journal: boolean;
}

export interface WildlifeSpeciesTable {
  readonly version: number;
  readonly species: readonly WildlifeSpeciesDefinition[];
}

export interface WildlifeSiteSpecies {
  readonly speciesId: string;
  /** Chance per schedule window that the species is at this site; 1 means always (ambient). */
  readonly chance: number;
}

/** An authored place: a seal cave, a shag rock, an islet colony, a goat headland. */
export interface WildlifeSite {
  readonly id: string;
  readonly name?: string;
  readonly habitat: WildlifeHabitat;
  readonly pos: Vec2;
  readonly radiusM: number;
  /** Chart place this site belongs to, when it has one. */
  readonly placeId?: string;
  readonly species: readonly WildlifeSiteSpecies[];
}

/** An authored clear-water path for travelling groups, in whole metres. */
export interface WildlifeLane {
  readonly id: string;
  readonly habitat: WildlifeHabitat;
  readonly points: readonly Vec2[];
}

export interface WildlifeScheduleParams {
  /** UTC-aligned window for cell and site events, seconds. */
  readonly windowSec: number;
  /** How long an event may run past the end of its window, seconds. */
  readonly spillSec: number;
  readonly cellSizeM: number;
  /** Chance of a cell event per cell and window, by the cell's habitat, before condition factors. */
  readonly cellChance: Readonly<Partial<Record<WildlifeHabitat, number>>>;
  readonly zoneSizeM: number;
  readonly zoneBlockSec: number;
  readonly zoneChance: number;
  /** Windows before the same species may return to the same cell or site. */
  readonly repeatCooldownWindows: number;
  /** Multipliers on cell and site chances. Storms are excluded by species rules. */
  readonly factors: { readonly night: number; readonly rough: number };
  /** Seconds over which a group leaves when a newer weather revision excludes it. */
  readonly leaveFadeSec: number;
  /** Visibility at which sighting radii reach full length, metres. */
  readonly clearVisibilityM: number;
}

/** Inputs for the habitat bake (tools/wildlife, slice W2). */
export interface WildlifeBakeRules {
  readonly openSeaMinDepthM: number;
  readonly openSeaMinShoreDistanceM: number;
  readonly reefHaloM: number;
  readonly shoreLandMaxElevationM: number;
  readonly shoreLandMaxDistanceM: number;
  readonly laneSampleStepM: number;
}

/** Authored wildlife data for one region (shared/data/wildlife/<region>.json). */
export interface WildlifeRegionData {
  readonly regionId: string;
  /** Bumped whenever a change alters outcomes. The server refuses claims made against another revision. */
  readonly revision: number;
  readonly seed: number;
  readonly excludedSpecies?: readonly string[];
  readonly schedule: WildlifeScheduleParams;
  readonly bake: WildlifeBakeRules;
  readonly sites: readonly WildlifeSite[];
  readonly lanes: readonly WildlifeLane[];
}

/** Generated from the region tiles (slice W2). Whole numbers only, so PHP and TypeScript agree exactly. */
export interface WildlifeHabitatGrid {
  readonly regionId: string;
  readonly revision: number;
  readonly cellSizeM: number;
  readonly columns: number;
  readonly rows: number;
  readonly origin: Vec2;
  /** Row-major from the south-west cell; null for land beyond the shore band. */
  readonly cells: readonly (WildlifeHabitat | null)[];
  readonly anchors: readonly WildlifePlacement[];
}

export interface WildlifePlacement extends Vec2 {
  readonly speciesId: string;
  readonly cell: number;
  readonly habitat: WildlifeHabitat;
  readonly depthM: number;
  readonly siteId?: string;
  readonly laneId?: string;
  /** End of this clearance-checked straight section; both endpoints are whole metres. */
  readonly to?: Vec2;
}

/** Wildlife portion of the existing presence snapshot. The enclosing response supplies server UTC. */
export interface WildlifeWeatherRecord {
  readonly effectiveUtcSec: number;
  readonly seaState: SeaStateId;
  readonly visibilityM: number;
}
export interface WildlifeReplaySync {
  readonly regionId: string;
  /** Current revision and, if already announced, its successor, ordered by activation time. */
  readonly revisions: readonly { readonly revision: number; readonly activeFromUtcSec: number }[];
  /** Predecessor at sync UTC minus two hours, followed by every accepted change. */
  readonly weather: readonly WildlifeWeatherRecord[];
}

/** Conditions at an event's start. Weather from the accepted snapshot; day phase and season from the calendar. */
export interface WildlifeConditions {
  readonly seaState: SeaStateId;
  readonly visibilityM: number;
  readonly dayPhase: DayPhase;
  readonly season: Season;
}

export type WildlifeTrack =
  | {
      readonly kind: 'lane';
      readonly laneId: string;
      readonly from: Vec2;
      readonly to: Vec2;
      /** Distance along the lane at the event's start, metres. */
      readonly startM: number;
      readonly direction: 1 | -1;
      readonly speedMs: number;
    }
  | {
      readonly kind: 'loiter';
      readonly centre: Vec2;
      readonly radiusM: number;
      /** Seconds per circuit; 0 means the group stays at the centre. */
      readonly periodSec: number;
    };

/** One scheduled group. Identical for every client with the same data, weather snapshots and UTC. */
export interface WildlifeEvent {
  /** Stable key: region/revision/seed/layer/cell, site or zone/window. Journal claims cite it. */
  readonly key: string;
  readonly speciesId: string;
  readonly layer: 'cell' | 'site' | 'zone';
  readonly startUtcSec: number;
  readonly endUtcSec: number;
  readonly count: number;
  readonly track: WildlifeTrack;
  readonly siteId?: string;
  /** Scenery birds: a raft resting on the water until a ship puts it up, or a flock over a boat hauling nets. */
  readonly flock?: 'raft' | 'boat';
  /** Set when a newer weather revision excludes the species; the group leaves over `leaveFadeSec`. */
  readonly leavesAtUtcSec?: number;
}

/**
 * Future journal claim, folded into /presence/sync. The server recomputes the event and checks the
 * accepted trajectory; it never trusts this time or any client position. Idempotent per (character, eventKey).
 */
export interface SightingClaim {
  readonly eventKey: string;
  readonly wildlifeRevision: number;
  readonly observedAtUtcSec: number;
}

/* ------------------------------------------------------- fishing (draft) */

/** Draft for later (docs/wildlife.md §8). Nothing loads, validates or stores this yet. */
export type FishingGroundKind = 'shoal' | 'reef' | 'lamp' | 'trolling-lane';

/** Server-published coarse stock level: 0 below 10 % of capacity, 1 below 40 %, 2 below 75 %, 3 above. */
export type AbundanceBand = 0 | 1 | 2 | 3;

export interface FishingCatchRule {
  readonly commodityId: string;
  readonly seasons: readonly Season[];
  readonly dayPhases: readonly DayPhase[];
  readonly weight: number;
}

export interface FishingGroundDefinition {
  readonly id: string;
  readonly regionId: string;
  readonly kind: FishingGroundKind;
  readonly habitat: WildlifeHabitat;
  readonly centre: Vec2;
  readonly radiusM: number;
  /** Required for 'trolling-lane'. */
  readonly laneId?: string;
  readonly catches: readonly FishingCatchRule[];
  /** Integer units. The server's stock row starts full and regenerates by elapsed time. */
  readonly stockCapacityUnits: number;
  readonly regenUnitsPerHour: number;
  /** Cue species drawn by the shared schedule, shown only at or above the band. Never at band 0. */
  readonly cues: readonly { readonly speciesId: string; readonly minBand: Exclude<AbundanceBand, 0> }[];
  readonly charted: boolean;
}
