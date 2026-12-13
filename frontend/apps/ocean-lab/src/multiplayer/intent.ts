/**
 * Helm → movement intent. The browser only ever asks for a heading, a sail setting and oars; the
 * server plans the motion (docs/movement-sync.md). Pure, so the mapping and the send decision are
 * unit-tested without Babylon or a network.
 */
import type { SailPlan } from '@aos/contracts';

/** The helm order the server accepts, without the epoch and sequence the client adds. */
export interface HelmOrder {
  readonly headingDeg: number;
  readonly sails: SailPlan;
  readonly rowing: boolean;
}

export interface HelmReading {
  /** The local ship's current heading, radians clockwise from north. */
  readonly headingRad: number;
  /** The heading the autopilot is holding, when it steers; null under manual helm. */
  readonly autopilotCourseRad: number | null;
  readonly sails: SailPlan;
  /** Sweeps ordered out (running out or rowing). */
  readonly rowing: boolean;
  /** At anchor or moored in the lab: the server holds the ship with furled sails. */
  readonly held: boolean;
}

/** Smallest heading change worth an intent. Below it the server's plan already agrees. */
export const HEADING_RESEND_DEG = 1;

/** Degrees in [0, 360), rounded to 0.1° so equal headings compare equal. */
export function headingDeg(rad: number): number {
  const deg = ((((rad * 180) / Math.PI) % 360) + 360) % 360;
  const rounded = Math.round(deg * 10) / 10;
  return rounded >= 360 ? 0 : rounded;
}

/** What the helm asks for now: the autopilot's course when it steers, else the current heading. */
export function helmOrder(helm: HelmReading): HelmOrder {
  const course = helm.autopilotCourseRad ?? helm.headingRad;
  if (helm.held) return { headingDeg: headingDeg(helm.headingRad), sails: 'furled', rowing: false };
  return { headingDeg: headingDeg(course), sails: helm.sails, rowing: helm.rowing };
}

/** Shortest unsigned angle between two headings in degrees. */
export function headingGapDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Should this order go to the server? Only on a change: the first order, a new sail setting or oar
 * order, or a heading at least `HEADING_RESEND_DEG` away from the last order sent. The cadence
 * (at most one intent every `intentMinIntervalMs`, latest wins) is SyncClient's job.
 */
export function shouldSendOrder(last: HelmOrder | null, next: HelmOrder, minHeadingDeg = HEADING_RESEND_DEG): boolean {
  if (last === null) return true;
  if (last.sails !== next.sails || last.rowing !== next.rowing) return true;
  return headingGapDeg(last.headingDeg, next.headingDeg) >= minHeadingDeg;
}
