/**
 * Helm → movement intent. The browser asks for a heading, sails, oars and an optional stopping point; the
 * server plans the motion (docs/movement-sync.md). Pure, so the mapping and the send decision are
 * unit-tested without Babylon or a network.
 */
import type { SailPlan, Vec2 } from '@aos/contracts';
import type { HelmOrder } from '@aos/net-sync';
export type { HelmOrder };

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
  readonly stopAt?: Vec2;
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
  return {
    headingDeg: headingDeg(course),
    sails: helm.sails,
    rowing: helm.rowing,
    ...(helm.stopAt ? { stopAt: helm.stopAt } : {}),
  };
}

/** Shortest unsigned angle between two headings in degrees. */
export function headingGapDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Should this order go to the server? Only on a change: the first order, a new stop, sail setting or oar
 * order, or a heading at least `HEADING_RESEND_DEG` away from the last order sent. The cadence
 * (at most one intent every `intentMinIntervalMs`, latest wins) is SyncClient's job.
 */
export function shouldSendOrder(last: HelmOrder | null, next: HelmOrder, minHeadingDeg = HEADING_RESEND_DEG): boolean {
  if (last === null) return true;
  if (last.sails !== next.sails || last.rowing !== next.rowing) return true;
  if (last.stopAt?.x !== next.stopAt?.x || last.stopAt?.z !== next.stopAt?.z) return true;
  return headingGapDeg(last.headingDeg, next.headingDeg) >= minHeadingDeg;
}
