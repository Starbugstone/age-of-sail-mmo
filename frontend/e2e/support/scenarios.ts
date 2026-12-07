/**
 * Concept-art framings for `make captures` (e2e/capture.spec.ts). One entry per concept image in
 * docs/concept-art/. Tune the numbers here when the camera, sun path or world changes; keep the
 * intent. Viewport 1600×900 matches the concepts' 16:9 (1672×941).
 *
 * Assumptions to keep in sync with the packages:
 * - Open-water scenes start at the world's spawn point (WorldSystem.spawn must be open water).
 * - The sun sets in the west (heading 250° puts a western sunset ahead and to starboard).
 * - The chart place id 'wild-shore' exists (@aos/world chart data).
 * - Orbit > 0 moves the camera to the starboard quarter (bow to the right of the frame).
 */
import type { LabParams } from './lab';

export interface CaptureScenario {
  readonly id: string;
  readonly title: string;
  /** File in docs/concept-art/. */
  readonly concept: string;
  /** What to compare against the concept. */
  readonly compare: string;
  readonly params: LabParams;
  /** Give the ship way (knots) and sail this many seconds before capturing, so wakes exist. */
  readonly underWay?: { readonly speedKn: number; readonly seconds: number };
  /** Place the ship off a chart place instead of the spawn point. */
  readonly approach?: {
    readonly placeId: string;
    readonly distanceM: number;
    readonly headingOffsetDeg: number;
    readonly markApproach?: boolean;
  };
  /** Set a waypoint relative to the ship (bearing clockwise from north), e.g. to show a route line. */
  readonly waypoint?: { readonly bearingDeg: number; readonly distanceM: number };
}

const SAILING = { underWay: { speedKn: 6, seconds: 10 } } as const;
const BASE = { paused: 1, t: 100, quality: 'high', sea: 'breeze', windFrom: 315, windKn: 13, sails: 'full' } as const;

export const SCENARIOS: readonly CaptureScenario[] = [
  {
    id: 'close-zoom',
    title: 'Close chase zoom, late afternoon',
    concept: 'sailing-close-zoom.webp',
    compare:
      'Hull and rig detail, waterline contact, bow spray and wake, low camera over the water, horizon haze and islands.',
    params: { ...BASE, zoom: 0, orbit: 20, hour: 17.5, heading: 250 },
    ...SAILING,
  },
  {
    id: 'medium-zoom',
    title: 'Medium zoom at sunset (default navigation view)',
    concept: 'sailing-medium-zoom.webp',
    compare: 'Whole ship readable, wake trail, sun glint path ahead-right, wave silhouettes, distant coast and haze.',
    params: { ...BASE, zoom: 0.42, orbit: 15, hour: 18.5, heading: 250 },
    waypoint: { bearingDeg: 245, distanceM: 900 },
    ...SAILING,
  },
  {
    id: 'far-zoom',
    title: 'Far strategic zoom at sunset',
    concept: 'sailing-far-zoom.webp',
    compare: 'Ship still readable at small size, coastline context, whitecaps scale, sunset sky and glint.',
    params: { ...BASE, zoom: 0.72, orbit: 10, hour: 18.6, heading: 250 },
    waypoint: { bearingDeg: 258, distanceM: 1400 },
    ...SAILING,
  },
  {
    id: 'sunset',
    title: 'Open ocean at sunset (no HUD)',
    concept: 'ocean-sunset.webp',
    compare: 'Warm low sun, sky gradient and clouds, sun path on the water, wave shapes and foam, sail translucency.',
    params: { ...BASE, zoom: 0.1, orbit: 30, hour: 18.8, heading: 250, hud: 0 },
    ...SAILING,
  },
  {
    id: 'wild-shore',
    title: 'Approaching the wild shore',
    concept: 'wild-shore-refined.webp',
    compare:
      'Limestone strata, wet rock, beach, vegetation scale, turquoise shallows and shore foam against the ship scale.',
    params: { ...BASE, zoom: 0.32, orbit: 15, hour: 15.5 },
    approach: { placeId: 'wild-shore', distanceM: 600, headingOffsetDeg: -8, markApproach: true },
    ...SAILING,
  },
  {
    id: 'close-coastal-approach',
    title: 'Close approach framing off Wild Shore',
    concept: 'harbour-close-approach.webp',
    compare:
      'Placement of the HUD, direct bearing and waypoint at coastal approach distance in the current lab region.',
    params: { ...BASE, zoom: 0.22, orbit: 10, hour: 16 },
    approach: { placeId: 'wild-shore', distanceM: 350, headingOffsetDeg: -8, markApproach: true },
    ...SAILING,
  },
  {
    id: 'night',
    title: 'Night sailing (no HUD)',
    concept: 'night-sailing.webp',
    compare: 'Moonlight and its path on the water, lit stern windows and lanterns, readable silhouettes, stars.',
    params: { ...BASE, zoom: 0.05, orbit: 40, hour: 23, sea: 'calm', windKn: 9, heading: 250, hud: 0 },
    ...SAILING,
  },
  {
    id: 'storm',
    title: 'Storm at sea (no HUD)',
    concept: 'storm-at-sea.webp',
    compare: 'Steep dark waves, spray and foam, rain and low visibility, reefed sails, heavy hull motion, lanterns.',
    params: {
      ...BASE,
      zoom: 0.05,
      orbit: 35,
      hour: 15,
      sea: 'storm',
      windKn: 40,
      sails: 'reefed',
      heading: 250,
      hud: 0,
    },
    underWay: { speedKn: 4, seconds: 10 },
  },
  {
    id: 'chart',
    title: 'Chart open',
    concept: 'navigation-market-ui.webp',
    compare:
      'Portolan-style chart readability: coast ink, labels, ship marker, route line. The market panel is not in scope.',
    params: { ...BASE, zoom: 0.42, hour: 17.5, chart: 1 },
    waypoint: { bearingDeg: 100, distanceM: 1500 },
  },
];
