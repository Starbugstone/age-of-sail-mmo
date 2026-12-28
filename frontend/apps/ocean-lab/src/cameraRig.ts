import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { angleDelta, clamp, smooth, type QualityPreset, type ShipVisualSpec, type Vec2 } from '@aos/contracts';
import { fleet } from '@aos/trade-lab';
import { CameraDirector, type Steerable } from './cameraDirector';
import { CaptainView } from './captainView';
import { OrbitAxis } from './orbitFeel';

const CLOSE_RADIUS_M = 38;
const FAR_RADIUS_M = 650;
const RADIUS_RATIO = FAR_RADIUS_M / CLOSE_RADIUS_M;
const SAILING_ZOOM = 0.22;
/** Zoom where the low chase camera has fully rejoined the elevated navigation camera. */
const CHASE_END_ZOOM = 0.32;
/**
 * Camera distance from which the view counts as zoomed out: the end of the chase band, about
 * 94 m. Tuning default. Beyond it the camera no longer turns with the ship.
 */
export const OVERVIEW_DISTANCE_M = CLOSE_RADIUS_M * RADIUS_RATIO ** CHASE_END_ZOOM;

export interface HeadingFollow {
  /** The captain holds the helm: keys, touch helm or rudder, with no pilot steering. */
  manualHelm: boolean;
  /** The autopilot is setting the course. */
  autopilotActive: boolean;
  /** A waypoint or route is being sailed. */
  waypointActive: boolean;
  /** Camera distance from the ship, metres (`CameraRig.distanceM`). */
  distanceM: number;
}

/**
 * Only the captain's own helm at sailing distance turns the camera with the ship. Under a pilot,
 * or in an overview, the camera keeps its yaw; it still follows the ship's position and the
 * captain can still orbit it.
 */
export function cameraFollowsHeading({
  manualHelm,
  autopilotActive,
  waypointActive,
  distanceM,
}: HeadingFollow): boolean {
  return manualHelm && !autopilotActive && !waypointActive && distanceM < OVERVIEW_DISTANCE_M;
}
/** Leave open water between the brig's masthead and the coast on shorter sailing views. */
export function startingSailingZoom(helmInset: number): number {
  return SAILING_ZOOM + clamp(0.45 * (helmInset - 0.1), 0, 0.14);
}

const CHASE_FOV = 0.8;
const HALF_SPAN = Math.tan(CHASE_FOV / 2);
const DECK_LIMIT = -Math.log(5) / Math.log(RADIUS_RATIO);
type Hull = Pick<ShipVisualSpec, 'id' | 'lengthM' | 'beamM'>;
const kestrel = fleet['three-mast-trader'];
/** Pirate pose and the player's hull dimensions. Only supplied during a tracked rush. */
type Rush = { pos: Vec2; heading: number; lengthM: number; beamM: number };

/** The view stands a little off the wake, so the masts never hide the way ahead. */
export const ASTERN_ORBIT = 0.14;
/** Tilt range about the eye height each zoom gives, radians: down onto the deck, up to the sky. */
const TILT_DOWN = -0.62;
const TILT_UP = 0.34;

/**
 * One continuous zoom from close chase to elevated tactical view (concept art: close, medium, far
 * are one camera). Follows the logical horizontal position, ignores hull pitch/roll so the horizon
 * stays stable, and only lightly follows heave.
 */
export class CameraRig implements Steerable {
  readonly camera: ArcRotateCamera;
  // Positive travel scales the radius, negative travel scales the viewing window at 38 m.
  private gestureZoom = SAILING_ZOOM;
  private helmDrop = 0;
  private sailingFocus = 0;
  private deck: Hull | undefined;
  private tracking = false;
  private wheelTarget = this.gestureZoom;
  /** 0 = close chase, 1 = far tactical. Direct positioning cancels any pending wheel motion. */
  get zoom(): number {
    return Math.max(0, this.gestureZoom);
  }
  set zoom(value: number) {
    this.gestureZoom = this.wheelTarget = clamp(value, 0, 1);
  }
  /** Distance of the sailing camera from the ship before any tracked shot reframes it. */
  get distanceM(): number {
    return CLOSE_RADIUS_M * RADIUS_RATIO ** this.zoom;
  }
  get deckMagnification(): number {
    return HALF_SPAN / Math.tan(this.camera.fov / 2);
  }

  /** Fraction of the canvas height below the compact instruments. Zero for desktop or hidden HUD. */
  setHelmInset(bottomFraction: number): void {
    // The usual view leaves about 18% clear aft. At sailing zoom the full target
    // lift spans roughly a quarter of the screen at the stern. Keep some lift in reserve.
    this.helmDrop = Number.isFinite(bottomFraction) ? clamp((bottomFraction - 0.18) * 4, 0, 0.85) : 0;
  }

  setDeckView(hull: Hull, quality: QualityPreset): void {
    this.deck = quality === 'low' ? undefined : hull;
    if (!this.deck) {
      this.gestureZoom = this.zoom;
      this.wheelTarget = Math.max(0, this.wheelTarget);
    }
  }

  private get minZoom() {
    return this.deck && !this.tracking ? DECK_LIMIT : 0;
  }

  /** User orbit offset around the ship, radians. */
  orbitOffset = 0;
  /** User tilt from the zoom's own angle, radians, positive towards the horizon and the sky. */
  tilt = 0;
  /** Metres the view trails along the course while the ship gathers way. Presentation only. */
  trailM = 0;
  readonly director = new CameraDirector(this);
  private readonly yawAxis = new OrbitAxis();
  private readonly tiltAxis = new OrbitAxis();
  get alpha(): number {
    return this.captain.outsideAlpha;
  }

  /** He looks both ways at once. Round the ship a level sweep must not nod the view. */
  get freeLook(): boolean {
    return this.captain.shown;
  }

  /** The hand is on the view: stop any glide or camera move at once. */
  grab(): boolean {
    if (this.captain.shown) return this.captain.grab();
    const running = !!(this.yawAxis.velocity || this.tiltAxis.velocity);
    this.yawAxis.velocity = this.tiltAxis.velocity = 0;
    this.director.yield();
    return running;
  }

  /** The hand has moved the view since it was last sent somewhere: only then may a flick run on. */
  private led = true;

  /** A drag of the view, radians. */
  orbit(yawRad: number, tiltRad: number): void {
    this.led = true;
    if (this.captain.shown) return this.captain.look(yawRad, tiltRad);
    this.swing(yawRad, tiltRad);
  }

  private swing(yawRad: number, tiltRad: number): void {
    this.orbitOffset += yawRad;
    this.yawAxis.push(yawRad);
    const tilt = clamp(this.tilt + tiltRad, TILT_DOWN, TILT_UP);
    this.tiltAxis.push(tilt - this.tilt);
    this.tilt = tilt;
  }

  /** The hand let go at this speed, radians per second. */
  fling(yawRadS: number, tiltRadS: number): void {
    if (this.reducedMotion || !this.led) return;
    if (this.captain.shown) return this.captain.fling(yawRadS, tiltRadS);
    this.yawAxis.velocity = yawRadS;
    this.tiltAxis.velocity = tiltRadS;
  }

  nudge(yawRad: number, zoom: number, tiltRad: number): void {
    this.orbitOffset += yawRad;
    this.camera.alpha += yawRad;
    this.tilt = clamp(this.tilt + tiltRad, TILT_DOWN, TILT_UP);
    this.gestureZoom = clamp(this.gestureZoom + zoom, this.minZoom, 1);
    this.wheelTarget = clamp(this.wheelTarget + zoom, this.minZoom, 1);
  }

  /** To the captain's own eyes, or back outside. */
  toggleCaptain(): void {
    this.led = false;
    this.captain.toggle();
  }

  /** Bring the view back behind the ship, level. */
  recentre(headingRad: number): void {
    this.led = false;
    if (this.captain.shown) return this.captain.ahead();
    this.grab();
    this.director.play({ bearing: headingRad - ASTERN_ORBIT, tilt: 0, seconds: 0.9 });
  }
  /** Turn with the ship's heading (`cameraFollowsHeading`). Off, the yaw holds where it is. */
  followHeading = true;
  reducedMotion = false;
  significantHeightM = 0;
  private heldYaw: number | null = null;
  private readonly target = new Vector3();
  private heave = 0;
  private snapNext = true;
  towSpread = 0;
  private towFocus = 0;
  private boardingFocus = 0;
  private rail = 1;
  private portraitTrack = 0;
  private rescueFocus = 0;
  private rescueRail = 0;
  private rescueX = 0;
  private rescueZ = 0;
  private rushFocus = 0;
  private rushX = 0;
  private rushZ = 0;
  private rushRange = 0;
  /** The view from the captain's own eyes, which borrows this camera (captainView.ts). */
  readonly captain: CaptainView;

  constructor(scene: Scene, canvas: HTMLCanvasElement) {
    this.camera = new ArcRotateCamera('lab-camera', 0, 1.2, 120, Vector3.Zero(), scene);
    this.camera.minZ = 2; // Retain centimetre-scale depth separation at the middle harbour LOD.
    this.camera.maxZ = 30000;
    this.camera.fov = CHASE_FOV;
    // Keep the lab's own follow and pointer controls.
    this.camera.inputs.clear();
    this.captain = new CaptainView(this.camera);

    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1);
        if (this.captain.shown) return this.captain.magnify(Math.exp(-pixels * 0.002));
        this.director.yield();
        this.wheelTarget = clamp(Math.max(this.minZoom, this.wheelTarget) + pixels * 0.0008, this.minZoom, 1);
      },
      { passive: false },
    );
  }

  pinchZoom(factor: number): void {
    // Keep the distance under the fingers proportional throughout a pinch.
    if (!Number.isFinite(factor) || factor <= 0) return;
    if (this.captain.shown) return this.captain.magnify(1 / factor);
    this.director.yield();
    const start = Math.max(this.minZoom, this.gestureZoom);
    this.gestureZoom = this.wheelTarget = clamp(start + Math.log(factor) / Math.log(RADIUS_RATIO), this.minZoom, 1);
  }

  /** Wheel notches arrive in jumps. Ease across the intermediate detail levels even on a paused sea. */
  advanceZoom(frameSec: number): void {
    this.captain.giveBack();
    this.captain.step(frameSec, this.reducedMotion);
    this.director.step(frameSec);
    if (this.yawAxis.velocity || this.tiltAxis.velocity)
      this.swing(this.yawAxis.glide(frameSec), this.tiltAxis.glide(frameSec));
    this.camera.alpha += this.yawAxis.step(frameSec);
    this.tiltAxis.step(frameSec);
    // Temporarily return to chase for tracked shots. The first gesture there starts at chase.
    const goal = Math.max(this.minZoom, this.wheelTarget);
    const gap = goal - this.gestureZoom;
    if (!gap) return;
    if (this.reducedMotion || Math.abs(gap) < 0.0001) {
      this.gestureZoom = goal;
      return;
    }
    const step = Math.min(0.04, frameSec * 1.15);
    this.gestureZoom += clamp(gap * (1 - Math.exp(-frameSec / 0.105)), -step, step);
  }

  get aspect(): number {
    return this.camera.getEngine().getAspectRatio(this.camera);
  }

  trackingBearing(dx: number, dz: number) {
    const range = Math.max(1, Math.hypot(dx, dz));
    const offset = Math.min(1.38, Math.atan2(39, range) + 0.22);
    if (this.aspect >= 1) return Math.atan2(dx, dz) - offset;
    // Allow room for the second hull within the narrower horizontal field of view.
    const span = HALF_SPAN * this.aspect;
    const separation = 0.7 * span * (1 + this.camera.radius / range);
    return Math.atan2(dx, dz) - Math.min(offset, separation);
  }

  private aimAtRails(dx: number, dz: number, heading: number, rush: Rush, narrow: number) {
    // Project the midpoint onto the two waterline spines in turn. This follows a bow
    // meeting a broadside without jumping between individual knots as the decks roll.
    const sx = Math.sin(heading),
      sz = Math.cos(heading);
    const px = Math.sin(rush.heading),
      pz = Math.cos(rush.heading);
    const shipEnd = (rush.lengthM - rush.beamM) / 2;
    const pirateEnd = (kestrel.lengthM - kestrel.beamM) / 2;
    let x = dx / 2,
      z = dz / 2,
      ax = 0,
      az = 0;
    for (let i = 0; i < 2; i++) {
      const pirate = clamp((x - dx) * px + (z - dz) * pz, -pirateEnd, pirateEnd);
      ax = dx + px * pirate;
      az = dz + pz * pirate;
      const ship = clamp(ax * sx + az * sz, -shipEnd, shipEnd);
      x = sx * ship;
      z = sz * ship;
    }
    // Keep both crews amidships in frame, especially below the phone HUD.
    const rails = 0.6 - 0.4 * narrow;
    this.rushX = (dx + (ax + x - dx) * rails) / 2;
    this.rushZ = (dz + (az + z - dz) * rails) / 2;
    this.rushRange = Math.hypot(dx, dz);
  }

  update(
    dtSec: number,
    shipX: number,
    shipZ: number,
    headingRad: number,
    heaveM: number,
    watchBearing?: number,
    boardSide?: number,
    boat?: Vec2 | null,
    rush?: Rush | null,
  ): void {
    const tracking = watchBearing !== undefined || !!boat || !!boardSide;
    if (tracking !== this.tracking) {
      this.tracking = tracking;
      if ((this.snapNext || this.reducedMotion) && this.gestureZoom <= 0 && this.wheelTarget <= 0)
        this.gestureZoom = Math.max(this.minZoom, this.wheelTarget);
    }
    const z = this.zoom;
    const radius = CLOSE_RADIUS_M * RADIUS_RATIO ** z;
    const lowAngle = smooth(1 - clamp(z / CHASE_END_ZOOM, 0, 1));
    const turn = this.snapNext ? 1 : 1 - Math.exp(-dtSec / (this.reducedMotion ? 2.5 : 0.75));
    this.sailingFocus += (Number(!tracking) - this.sailingFocus) * turn;
    // See across rough water at sailing distance. Follow the blended sea state,
    // never individual crests, and keep both deck and overview framing fixed.
    const sea = smooth(clamp((this.significantHeightM - 3) / 2, 0, 1));
    const band = smooth(clamp(1 - Math.abs(z / SAILING_ZOOM - 1), 0, 1));
    const drop = this.reducedMotion ? 0 : sea * band * this.sailingFocus;
    const beta = 1.36 - 0.08 * z + 0.16 * lowAngle + 0.105 * drop;
    let lift = 6.5 + 32.5 * z - (1.1 + 16 * z) * lowAngle - 2.35 * drop;
    if (this.helmDrop) {
      // Lower the whole orbit, preserving the horizon angle, lens and picking rays.
      // Ease back to the original eye height at both ends of the sailing zoom.
      const weight = smooth(Math.min(z / SAILING_ZOOM, (1 - z) / (1 - SAILING_ZOOM)));
      lift *= 1 - this.helmDrop * weight * this.sailingFocus;
    }

    this.heave += (heaveM - this.heave) * (1 - Math.exp(-dtSec / (this.reducedMotion ? 3 : 1.2)));
    this.target.set(shipX, lift + this.heave * (this.reducedMotion ? 0.1 : 0.35), shipZ);
    if (this.trailM && !this.reducedMotion) {
      const trail = this.trailM * this.sailingFocus;
      this.target.x -= Math.sin(headingRad) * trail;
      this.target.z -= Math.cos(headingRad) * trail;
    }

    // Behind the ship: camera offset = -forward. ArcRotate position = (cos α sin β, cos β, sin α sin β).
    const behind = Math.atan2(-Math.cos(headingRad), -Math.sin(headingRad));
    // Hold the yaw the camera has now, so handing the helm to a pilot or zooming out never snaps the view.
    if (this.followHeading) {
      // A pilot who arrives lets go of the helm in the middle of a composed view: keep it.
      if (this.heldYaw !== null && this.director.framing) this.orbitOffset += angleDelta(behind, this.heldYaw);
      this.heldYaw = null;
    } else this.heldYaw ??= this.snapNext ? behind : this.camera.alpha - this.orbitOffset + this.yawAxis.lead;
    const yaw = this.heldYaw ?? behind;
    // The hand's own part of the turn is shown by its axis (advanceZoom), not by this slower follow.
    if (this.snapNext) this.yawAxis.lead = this.tiltAxis.lead = 0;
    let desiredAlpha =
      watchBearing === undefined ? yaw + this.orbitOffset - this.yawAxis.lead : -Math.PI / 2 - watchBearing;
    const boarding = !!boardSide && !this.reducedMotion;
    if (boardSide) this.rail = boardSide;
    this.boardingFocus += (Number(boarding) - this.boardingFocus) * (this.snapNext ? 1 : 1 - Math.exp(-dtSec * 1.65));
    const focus = this.boardingFocus;
    // On request, come outboard of the tender and look back at the rail. Looking
    // toward a close mark from the far rail would put the hull in front of it.
    let close = 0;
    if (boat) {
      this.rescueX = boat.x - shipX;
      this.rescueZ = boat.z - shipZ;
      const gap = Math.hypot(this.rescueX, this.rescueZ);
      const across = this.rescueX * Math.cos(headingRad) - this.rescueZ * Math.sin(headingRad);
      if (!this.rescueRail || Math.abs(across) > 3) this.rescueRail = Math.sign(across) || 1;
      close = smooth((72 - gap) / 34);
      const beam = (this.rescueRail > 0 ? 0 : Math.PI) - headingRad - this.rescueRail * 0.28;
      desiredAlpha += angleDelta(desiredAlpha, beam) * close;
    } else this.rescueRail = 0;
    this.rescueFocus += (close - this.rescueFocus) * (this.snapNext ? 1 : 1 - Math.exp(-dtSec * 1.6));
    const trackingRush = rush && watchBearing !== undefined && !boardSide && !boat && !this.reducedMotion;
    const step = this.snapNext ? 1 : dtSec / 1.6;
    this.rushFocus = clamp(this.rushFocus + (trackingRush ? step : -step), 0, 1);
    // Yield to the tactical end of the zoom and reserve the boarding shot's share
    // of the camera move if the player counters while the lines are still fast.
    const rushWeight = smooth(this.rushFocus) * smooth(clamp((0.65 - z) / 0.38, 0, 1)) * (1 - focus);
    const narrow = rushWeight > 0 ? clamp((1.3 - this.aspect) / 0.8, 0, 1) : 0;
    if (trackingRush) {
      const dx = rush.pos.x - shipX,
        dz = rush.pos.z - shipZ;
      this.aimAtRails(dx, dz, headingRad, rush, narrow);
      // Across the screen on desktop, along the taller axis on phones.
      const across = -Math.atan2(dx, dz) - 0.15 - 1.45 * narrow;
      desiredAlpha += angleDelta(desiredAlpha, across) * rushWeight;
    }
    const portrait = watchBearing !== undefined && !boat && this.aspect < 1;
    this.portraitTrack += (Number(portrait) - this.portraitTrack) * turn;
    this.snapNext = false;
    let d = desiredAlpha - this.camera.alpha;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.camera.alpha += d * turn;
    this.camera.beta = beta;
    this.camera.radius = radius;
    const tilt = (this.tilt - this.tiltAxis.lead) * this.sailingFocus;
    // Keep the eye clear of the crests however far up the captain looks.
    if (tilt) {
      const floor = clamp((2.5 + this.significantHeightM - this.target.y) / radius, -1, 1);
      this.camera.beta = Math.min(beta + tilt, Math.max(beta, Math.acos(floor)));
    }
    // A cancelled cast has no haul animation to ease the camera home.
    const tow = tracking || this.reducedMotion ? 0 : this.towSpread;
    this.towFocus = Math.max(tow, this.towFocus * (1 - turn));
    // Keep the pocket in the chase view. Leave deck zoom and the chart-scale orbit alone.
    const towFrame =
      this.towFocus * smooth(clamp(this.gestureZoom / 0.18, 0, 1)) * smooth(clamp((0.55 - z) / 0.23, 0, 1));
    if (towFrame > 0.001) {
      this.target.x -= Math.sin(headingRad) * 20 * towFrame;
      this.target.z -= Math.cos(headingRad) * 20 * towFrame;
      this.target.y += (1.5 - lift) * towFrame;
      this.camera.beta += (1.18 - beta) * towFrame;
      this.camera.radius += 12 * towFrame;
    }
    if (this.rescueFocus > 0.001) {
      const weight = this.rescueFocus;
      const gap = Math.hypot(this.rescueX, this.rescueZ);
      const narrow = this.aspect < 1;
      const frame = (narrow ? 24 : 14) + 32 * z + Math.max(0, gap - 8) * (narrow ? 1.18 : 0.72);
      this.camera.beta += (1.2 - beta) * weight;
      this.camera.radius += (frame - radius) * weight;
      this.target.x += this.rescueX * 0.78 * weight;
      this.target.z += this.rescueZ * 0.78 * weight;
      this.target.y += ((narrow ? 1.75 : 1.55) + this.heave * 0.3 - this.target.y) * weight;
    }
    if (this.portraitTrack > 0.001) {
      // Pan to leave the player left of centre and the enemy colours below the phone HUD.
      const shift = this.portraitTrack * radius * HALF_SPAN * this.aspect * 0.34;
      this.target.x -= Math.sin(this.camera.alpha) * shift;
      this.target.z += Math.cos(this.camera.alpha) * shift;
      this.target.y += this.portraitTrack * 6;
    }
    if (rushWeight > 0) {
      const frame = 23 + 32 * z + 24 * narrow + (0.9 + 0.55 * narrow) * Math.max(0, this.rushRange - 18);
      this.camera.beta += (0.57 - this.camera.beta) * rushWeight;
      this.camera.radius += (frame - this.camera.radius) * rushWeight;
      this.target.x += (shipX + this.rushX - this.target.x) * rushWeight;
      this.target.z += (shipZ + this.rushZ - this.target.z) * rushWeight;
      this.target.y += (3.8 + this.heave * 0.3 - this.target.y) * rushWeight;
    }
    if (focus > 0.001) {
      // Stay in the sailing camera and ease above the joined rails. Preserve the helm and user zoom.
      const centre = behind - this.rail * 0.04;
      this.camera.alpha +=
        Math.atan2(Math.sin(centre - this.camera.alpha), Math.cos(centre - this.camera.alpha)) * focus;
      this.camera.beta += (0.65 - beta) * focus;
      this.camera.radius += (Math.min(radius, this.aspect < 1 ? 29 : 20) - radius) * focus;
      this.target.x += (shipX + this.rail * 5.45 * Math.cos(headingRad) - this.target.x) * focus;
      this.target.z += (shipZ - this.rail * 5.45 * Math.sin(headingRad) - this.target.z) * focus;
      this.target.y += ((this.aspect < 1 ? 5 : 3.7) - this.target.y) * focus;
    }
    this.camera.target.copyFrom(this.target);
    this.camera.fov = CHASE_FOV;
    if (this.deck && this.gestureZoom < 0) {
      // Let the lens open before panning off the deck, and the other shot clear before closing in.
      const clear = 1 - Math.max(focus, this.rescueFocus, this.portraitTrack, rushWeight);
      const optical = this.gestureZoom * clear;
      this.camera.fov = 2 * Math.atan(HALF_SPAN * RADIUS_RATIO ** optical);
      // The trader's helm is forward of the mizzen. Aim at chest height between the helm
      // and the aft rail hand. Only the eye moves, so the water grid still follows the hull.
      const weight = smooth(optical / DECK_LIMIT);
      const aft = this.deck.lengthM * (this.deck.id === 'three-mast-trader' ? 0.23 : 0.3);
      this.camera.target.x -= Math.sin(headingRad) * aft * weight;
      this.camera.target.z -= Math.cos(headingRad) * aft * weight;
      this.camera.target.y += (this.deck.beamM * 0.46 + 1.1 - lift) * weight;
      // Clear the stern rail, then dip under the canvas as the eye rounds either quarter.
      const astern = smooth(clamp(Math.cos(this.camera.alpha - behind) / Math.SQRT1_2, 0, 1));
      this.camera.beta -= (0.11 + 0.18 * astern) * weight;
    }
  }

  /** Discard the previous location's swell without changing the player's view controls. */
  resetHeave(): void {
    this.heave = 0;
  }

  /** Jump straight to the follow position on the next update (teleport, reset, test step). */
  snap(): void {
    this.snapNext = true;
  }

  get focus(): Vector3 {
    return this.target;
  }
}
