import sky from '@shared/data/ocean/sky.json';

const { deckHeightM, speedFactor, veerDeg, fadeSec, hysteresis } = sky.drift;
const PERIOD = sky.deck.tilePeriod;
const VEER = (veerDeg * Math.PI) / 180;

interface Point {
  x: number;
  z: number;
}

/**
 * Moves the painted cloud deck with the wind aloft (docs/weather-service.md#sky-on-the-client).
 *
 * Positions are in deck heights, x east and z north. The deck drifts by `s`; a view ray that meets
 * the deck at p shows the cloud that started at p − s. The atlas is one viewpoint of a deck that
 * repeats every tile period, so the shaders look it up at the drift less a whole number of tiles:
 * the same clouds, read near the zenith of the atlas where it is sharpest. When the drift passes
 * half a tile, a second view anchored on the nearer tile fades in over fadeSec and takes over.
 */
export class CloudDrift {
  /** (view 0 east, view 0 north, view 1 east, view 1 north) for the cloudShift uniform. */
  readonly shift = { x: 0, y: 0, z: 0, w: 0 };
  /** Weight of view 1 (cloudBlend uniform). */
  blend = 0;
  private readonly s: Point = { x: 0, z: 0 };
  private readonly anchors: [Point, Point] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];
  private shown: 0 | 1 = 0;
  private fade = 1;
  private time: number | undefined;

  /** Deck heights per second toward the heading the clouds move to. */
  static speed(windSpeedMs: number): number {
    return (Math.max(0, windSpeedMs) * speedFactor) / deckHeightM;
  }

  /** Cloud motion heading, clockwise from north: downwind, veered with height. */
  static heading(windFromRad: number): number {
    return windFromRad + Math.PI + VEER;
  }

  /**
   * Advance to scene time t (seconds). Sky and water both call this with the same frame time;
   * the second call is free. Reduced motion holds the clouds where they are.
   */
  advance(t: number, windFromRad: number, windSpeedMs: number, still = false): void {
    if (t === this.time) return;
    // A clock that runs backwards (a reset) moves nothing.
    const dt = this.time === undefined || still ? 0 : Math.max(0, t - this.time);
    this.time = t;
    if (dt > 0) {
      const speed = CloudDrift.speed(windSpeedMs);
      const heading = CloudDrift.heading(windFromRad);
      this.s.x += Math.sin(heading) * speed * dt;
      this.s.z += Math.cos(heading) * speed * dt;
      if (this.fade < 1) this.fade = Math.min(1, this.fade + dt / fadeSec);
      // A step longer than a fade (control.step(), a hidden tab) shows the clouds where they now
      // are at once: there is nothing on screen to fade from.
      if (dt >= fadeSec) this.jump();
    }
    if (this.fade >= 1) this.settle();
    const f = this.fade * this.fade * (3 - 2 * this.fade);
    this.blend = this.shown === 1 ? f : 1 - f;
    const [a, b] = this.anchors;
    this.shift.x = this.s.x - a.x;
    this.shift.y = this.s.z - a.z;
    this.shift.z = this.s.x - b.x;
    this.shift.w = this.s.z - b.z;
  }

  /** Drift of the view mostly on screen, for tests and diagnostics. */
  get offset(): number {
    const anchor = this.anchors[this.blend < 0.5 ? 0 : 1];
    return Math.hypot(this.s.x - anchor.x, this.s.z - anchor.z);
  }

  private jump(): void {
    const near = { x: PERIOD * Math.round(this.s.x / PERIOD), z: PERIOD * Math.round(this.s.z / PERIOD) };
    for (const anchor of this.anchors) {
      anchor.x = near.x;
      anchor.z = near.z;
    }
    this.fade = 1;
  }

  private settle(): void {
    const shown = this.anchors[this.shown];
    // Keep the numbers small: only offsets from the anchors reach the shaders.
    this.s.x -= shown.x;
    this.s.z -= shown.z;
    this.anchors[1 - this.shown]!.x -= shown.x;
    this.anchors[1 - this.shown]!.z -= shown.z;
    shown.x = shown.z = 0;
    const near = { x: PERIOD * Math.round(this.s.x / PERIOD), z: PERIOD * Math.round(this.s.z / PERIOD) };
    if (near.x === 0 && near.z === 0) return;
    if (Math.hypot(this.s.x, this.s.z) - Math.hypot(this.s.x - near.x, this.s.z - near.z) < hysteresis * PERIOD) return;
    const next = (1 - this.shown) as 0 | 1;
    this.anchors[next].x = near.x;
    this.anchors[next].z = near.z;
    this.shown = next;
    this.fade = 0;
  }
}

/** CPU mirror of deckPoint() in sky.ts: where view ray d (unit, y up) meets the curved deck. */
export function deckPoint(d: { x: number; y: number; z: number }): Point {
  const k = sky.deck.curve;
  const scale = 2 / (d.y + Math.sqrt(d.y * d.y + 4 * k));
  return { x: d.x * scale, z: d.z * scale };
}

/** CPU mirror of deckRay() then the dome's atlas lookup: atlas (u, v) for deck point p. */
export function deckAtlasUV(p: Point): { u: number; v: number } {
  const k = sky.deck.curve;
  const lift = 1 - k * (p.x * p.x + p.z * p.z);
  const up = Math.max(0, (2 * lift) / (1 + Math.sqrt(Math.max(0, 1 + 4 * k * lift))));
  const u = Math.atan2(p.x, p.z) / (2 * Math.PI);
  return { u: u - Math.floor(u), v: (Math.atan2(up, Math.hypot(p.x, p.z)) * 2) / Math.PI };
}
