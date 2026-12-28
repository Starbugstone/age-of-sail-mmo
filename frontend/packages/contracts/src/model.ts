/**
 * Pure, renderer-free contracts shared by every package and by the future PHP port.
 * Nothing in this file may import Babylon, the DOM or Vue.
 *
 * Conventions (binding):
 * - Units: metres, seconds, radians, kilograms. Knots and nautical miles are display-only.
 * - World plane: +x = east, +z = north, +y = up (matches Babylon's left-handed world).
 * - Heading and bearing: radians clockwise from north (0 = N, π/2 = E), normalised to [0, 2π).
 * - Wind direction: where the wind blows FROM, same angle convention (nautical usage).
 * - Time: continuous seconds since the lab epoch. Models never read wall-clock time.
 * - Logical scale equals visual scale in the lab (1 world unit = 1 metre).
 */

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Bounds2 {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

export interface WindState {
  /** Direction the wind blows from, radians clockwise from north. */
  readonly fromRad: number;
  /** True wind speed, m/s. */
  readonly speedMs: number;
  /**
   * Instantaneous gust multiplier already applied to `speedMs` (1 = the weather revision's mean wind).
   * Absent on a steady wind. Visual layers use it for gust intensity (cat's-paws, flutter, audio).
   */
  readonly gust?: number;
}

export type SeaStateId = 'calm' | 'breeze' | 'rough' | 'storm';
export type QualityPreset = 'low' | 'medium' | 'high';

/** Continuous regional water/sky parameters. Directions describe travelling waves. */
export interface WeatherState {
  readonly cloudCover: number;
  readonly overcast: number;
  readonly precipitation: number;
  readonly visibilityM: number;
  readonly significantHeightM: number;
  readonly swellToRad: number;
  readonly peakPeriodSec: number;
  readonly windSeaFraction: number;
  readonly breaking: number;
}

/** Accepted region projection. Epoch milliseconds are converted once at the client boundary. */
export interface RegionalWeatherSnapshot {
  readonly regionId: string;
  readonly revision: number;
  readonly effectiveAtMs: number;
  readonly seaState: SeaStateId;
  readonly wind: WindState;
  readonly waveSeed: number;
}

/**
 * Observed sky over the ship (MET Norway via the server). Visual only: no gameplay rule reads it.
 * `cloud` is the reported cloud area fraction, 0–1. `rainMm` is the forecast precipitation for the
 * provider's interval (usually the next hour).
 */
export interface SkyObservation {
  readonly cloud: number;
  readonly rainMm: number;
}

export interface EnvironmentState {
  readonly seaState: SeaStateId;
  readonly wind: WindState;
  /** Local solar time, 0–24. 6 ≈ sunrise, 12 = noon, 19 ≈ sunset, 0 = midnight. */
  readonly timeOfDayHours: number;
  /** Observed sky. Absent: the sky follows the sea-state preset. */
  readonly sky?: SkyObservation;
}

/* ------------------------------------------------------------------ waves */

export interface WaveSurfaceSample {
  /** Water surface height above mean sea level at the queried world (x, z), metres. */
  readonly height: number;
  /** Unit surface normal. */
  readonly normal: Vec3;
}

/**
 * CPU wave sampler. Must agree with the GPU vertex shader for the same wave definition,
 * world position and time (shared parameters, phase, time origin and units).
 * At each inverse iteration use the current frame’s local mesh spacing and projected
 * pixel footprint. The fine patches follow the focus hull and the camera. CPU and GPU
 * attenuate short waves continuously using the larger footprint at the query position.
 * Filter the wind-wave fundamental and its second harmonic at their own frequencies.
 * Both samplers include the long swell groups’ directional spread in phase and derivatives.
 * Queries are in rendered world coordinates: implementations resolve Gerstner horizontal
 * displacement (bounded inverse iteration) so the result is the surface at (x, z).
 */
export interface WaveSampler {
  /** Changes only when the surface is replaced instantly. Continuous weather keeps its history. */
  readonly resetSerial?: number;
  /** Borrowed result, valid until the next sample() from this sampler. Copy values to retain them. */
  sample(x: number, z: number, timeSec: number): WaveSurfaceSample;
  /** Allocation-free height query for multi-point hull fitting. */
  heightAt?(x: number, z: number, timeSec: number): number;
}

/* ------------------------------------------------------------------ world */

/**
 * Read-only terrain query. Pure data access: usable by the sailing model, AI traffic and,
 * later, mirrored by PHP for server-side path validation.
 */
export interface WorldQuery {
  /** Chart shoreline distance in metres. Negative in water. */
  signedDistance?(x: number, z: number): number;
  /** Horizontal clearance to solid harbour structures for a prospective anchor swing. */
  distanceToLanding?(x: number, z: number): number;
  /** Optional solid fixtures, in chart-datum metres. Return -Infinity outside their footprint. */
  obstructionAt?(x: number, z: number): number;
  readonly bounds: Bounds2;
  /** Terrain or seabed elevation relative to mean sea level, metres. Negative = under water. */
  elevationAt(x: number, z: number): number;
}

export type ChartPlaceKind =
  'cape' | 'bay' | 'island' | 'landmark' | 'anchorage' | 'reef' | 'port' | 'fishing-ground' | 'patrol' | 'distress';

export type ChartPlace = {
  readonly id: string;
  readonly name: string;
  readonly pos: Vec2;
} & (
  | { readonly kind: Exclude<ChartPlaceKind, 'port' | 'fishing-ground' | 'patrol' | 'distress'> }
  | {
      readonly kind: 'port';
      /** Authority's current control of this settlement, independent of its geography. */
      readonly owner?: string;
      /** Onshore name and town symbol. The navigable anchorage remains at pos. */
      readonly settlement: Vec2;
      /** Solid landing footprints in world metres, separate from the natural coastline. */
      readonly landing: ReadonlyArray<ReadonlyArray<Vec2>>;
    }
  | { readonly kind: 'fishing-ground'; readonly radiusM: number }
  | { readonly kind: 'patrol'; readonly radiusM: number }
  | { readonly kind: 'distress'; readonly radiusM: number }
);

/** Vector chart of a region. Drawn by the minimap and chart view. */
export interface ChartData {
  readonly regionId: string;
  readonly bounds: Bounds2;
  /** Closed coastline rings at mean sea level, world coordinates. */
  readonly coastlines: ReadonlyArray<ReadonlyArray<Vec2>>;
  /** Optional closed rings marking shallow water hazards (e.g. elevation > -3 m). */
  readonly shallows: ReadonlyArray<ReadonlyArray<Vec2>>;
  /** Optional inland topographic contours, in ascending elevation order. */
  readonly relief?: ReadonlyArray<{ readonly elevationM: number; readonly rings: ReadonlyArray<ReadonlyArray<Vec2>> }>;
  readonly places: ReadonlyArray<ChartPlace>;
}

/* --------------------------------------------------------- sailing model */

export type SailPlan = 'furled' | 'reefed' | 'full';

export interface HelmInput {
  /** Optional level order. Omission retains the current sweep order. */
  readonly rowing?: boolean;
  /** -1 = full rudder to port (turn left), +1 = full rudder to starboard (turn right). */
  readonly rudder: number;
  readonly sails: SailPlan;
}

export interface ShipRowing {
  readonly phase: 'stowed' | 'running-out' | 'rowing' | 'shipping';
  /** Fraction of the reversible journey from the gangway to the working stroke. */
  readonly deployment: number;
}

export const STOWED_SWEEPS: ShipRowing = { phase: 'stowed', deployment: 0 };
export function sweepsOrdered(state: ShipRowing | undefined): boolean {
  return state?.phase === 'running-out' || state?.phase === 'rowing';
}

export interface ShipAnchor {
  readonly phase: 'setting' | 'holding' | 'weighing';
  /** Seabed position at the bow when the drop was accepted. */
  readonly point: Vec2;
  readonly weighRemainingSec: number;
}

/** Authoritative-style horizontal state. Never includes cosmetic wave motion. */
export interface ShipMotionState {
  readonly mooredAt?: string;
  readonly rowing?: ShipRowing;
  readonly anchor?: ShipAnchor;
  readonly pos: Vec2;
  readonly headingRad: number;
  /** Speed through the water along the heading, m/s. */
  readonly speedMs: number;
  readonly yawRateRadS: number;
  readonly sails: SailPlan;
  /** 0 = luffing/empty, 1 = fully drawing. For visuals and audio. */
  readonly sailFill: number;
  readonly grounded: boolean;
  readonly scraping?: boolean;
  /** A pier blocked this tick's motion, independent of keel clearance. */
  readonly pierContact?: boolean;
  readonly clearanceM?: number;
  readonly squatM?: number;
}

/**
 * Where the player ship's horizontal motion comes from. The lab uses a local simulation;
 * the game will swap in a follower of server-approved timed path segments.
 */
export interface ShipMotionSource {
  current(): ShipMotionState;
}

/** Data-driven hull tuning (lives in shared/data/ships). Tuning defaults, not historical measurements. */
export type BuoyancyLayout = 'tripod' | 'waterplane';

export interface HullPhysics {
  readonly tripodQualities?: readonly string[];
  readonly tripodPoints?: readonly Vec3[];
  readonly addedMassFactor: number;
  readonly metacentricHeightM: number;
  /** Stern, midships and bow shares of the total mass. */
  readonly emptyMassShares: readonly number[];
  readonly cargoMassShares: readonly number[];
  readonly capsuleLengthM: number;
  readonly capsuleRadiusM: number;
}

export interface HullDefinition {
  readonly physics?: HullPhysics;
  readonly id: string;
  readonly name: string;
  readonly lengthM: number;
  readonly beamM: number;
  readonly draftEmptyM: number;
  readonly draftLoadedM: number;
  readonly massEmptyKg: number;
  readonly cargoCapacityKg: number;
  /** True-wind polar: target speed as a fraction of true wind speed by true wind angle (0 = head to wind). */
  readonly polar: {
    readonly twaDeg: ReadonlyArray<number>;
    readonly speedFactor: ReadonlyArray<number>;
  };
  readonly rowingSpeedMs: number;
  readonly maxSpeedMs: number;
  /** Time constant for reaching target speed, seconds (empty hull). */
  readonly accelTimeSec: number;
  readonly coastTimeSec: number;
  readonly maxYawRateRadS: number;
  readonly yawAccelRadS2: number;
}

/* ----------------------------------------------------------- ship visual */

export interface ShipVisualSpec {
  readonly id: string;
  readonly lengthM: number;
  readonly beamM: number;
  /** Hull sample points in ship-local metres (+x starboard, +y up, +z bow), on the design waterline at y = 0. */
  readonly buoyancyPoints: ReadonlyArray<Vec3>;
  /** Named attachment points in ship-local metres: e.g. bowWake, sternWake, lanternStern, flagTop. */
  readonly anchors: Readonly<Record<string, Vec3>>;
}

/** Final rendered pose of a ship: logical horizontal position plus cosmetic wave response. */
export interface ShipPose {
  /** Visual deflection from the navigational heading. */
  readonly waveYawRad?: number;
  readonly pos: Vec2;
  readonly headingRad: number;
  readonly heaveM: number;
  /** Bow-up positive. */
  readonly pitchRad: number;
  /** Starboard-down positive. */
  readonly rollRad: number;
}

export type CrewLod = 'full' | 'simple' | 'hidden';
export type CrewActivity =
  | 'idle'
  | 'helm'
  | 'lookout'
  | 'patrol'
  | 'coiling'
  | 'hauling'
  | 'haul net'
  | 'capstan'
  | 'rowing'
  | 'boarding'
  | 'securing';
export interface CrewInspection {
  readonly lod: CrewLod;
  readonly count: number;
  readonly activities: readonly CrewActivity[];
}

export interface BoardingParty {
  readonly age: number;
  readonly side: number;
  readonly beam: number;
  readonly defenders: boolean;
  readonly landing?: readonly Vec3[];
  /** Visual cue for the Kestrel rush only. Bearing from this bow, positive to starboard. */
  readonly rush?: { readonly bearingRad: number; readonly latchedSec?: number };
}
/** Visual helm override. Colours are sRGB #rrggbb from the validated captain palette. */
export interface SkipperLook {
  readonly skin: string;
  readonly hair: string;
  readonly coat: string;
  readonly sash: string;
  readonly hat: boolean;
  readonly beard: boolean;
  readonly queue: boolean;
  readonly female: boolean;
}

export interface RigState {
  /** The camera stands in the captain's eyes this frame. */
  readonly captainView?: boolean;
  /** The pulled-back camera must keep both captains' guns and sweeps visible. */
  readonly duelParticipant?: boolean;
  /** Water surface in scene metres at the design waterline probes, in buoyancyPoints order. */
  readonly waterHeightsM?: readonly number[] | undefined;
  readonly skipper?: SkipperLook;
  readonly boarding?: BoardingParty | undefined;
  /** Visual wear on hull, deck and sailcloth, from sound (0) to wrecked (1). */
  readonly damageFraction?: number;
  /** Last settled hull damage, including outside an encounter. */
  readonly priorDamageFraction?: number;
  readonly rowing?: ShipRowing;
  readonly rudder?: number;
  readonly haulUntilSec?: number;
  /** Working rail, -1 port or +1 starboard, during net handling. */
  readonly netSide?: number;
  readonly weighRemainingSec?: number;
  /** Suppress cyclic sail and pennant flutter when reduced motion is requested. */
  readonly reducedMotion?: boolean;
  /** Apparent wind angle relative to the bow, radians, positive from starboard. */
  readonly apparentWindRelRad: number;
  readonly apparentWindSpeedMs: number;
  readonly sails: SailPlan;
  readonly sailFill: number;
  readonly speedMs: number;
  /** Lanterns and stern windows lit (dusk and night). */
  readonly lightsOn: boolean;
}
