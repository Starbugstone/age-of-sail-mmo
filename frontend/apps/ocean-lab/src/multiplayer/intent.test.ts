import { describe, expect, it } from 'vitest';
import { headingDeg, headingGapDeg, helmOrder, shouldSendOrder, type HelmReading } from './intent';

const deg = (d: number) => (d * Math.PI) / 180;
const reading = (patch: Partial<HelmReading> = {}): HelmReading => ({
  headingRad: deg(90),
  autopilotCourseRad: null,
  sails: 'full',
  rowing: false,
  held: false,
  ...patch,
});

describe('helm → intent', () => {
  it('asks for the current heading under manual helm', () => {
    expect(helmOrder(reading())).toEqual({ headingDeg: 90, sails: 'full', rowing: false });
  });

  it("asks for the autopilot's course when it steers, not the ship's heading", () => {
    expect(helmOrder(reading({ headingRad: deg(80), autopilotCourseRad: deg(135) })).headingDeg).toBe(135);
  });

  it('passes the sail plan and oars through', () => {
    expect(helmOrder(reading({ sails: 'reefed', rowing: true }))).toEqual({
      headingDeg: 90,
      sails: 'reefed',
      rowing: true,
    });
  });

  it('holds an anchored or moored ship with furled sails and no oars, on her heading', () => {
    expect(helmOrder(reading({ held: true, rowing: true, autopilotCourseRad: deg(200) }))).toEqual({
      headingDeg: 90,
      sails: 'furled',
      rowing: false,
    });
  });

  it('wraps headings into [0, 360) and rounds to 0.1°', () => {
    expect(headingDeg(deg(-10))).toBe(350);
    expect(headingDeg(deg(370))).toBe(10);
    expect(headingDeg(deg(359.99))).toBe(0);
    expect(headingDeg(deg(12.345))).toBe(12.3);
  });
});

describe('send decision', () => {
  const order = { headingDeg: 90, sails: 'full', rowing: false } as const;

  it('sends the first order', () => {
    expect(shouldSendOrder(null, order)).toBe(true);
  });

  it('skips heading drift under 1° and sends from 1° on', () => {
    expect(shouldSendOrder(order, { ...order, headingDeg: 90.9 })).toBe(false);
    expect(shouldSendOrder(order, { ...order, headingDeg: 91 })).toBe(true);
  });

  it('measures heading change the short way round north', () => {
    expect(headingGapDeg(359.5, 0.3)).toBeCloseTo(0.8);
    expect(shouldSendOrder({ ...order, headingDeg: 359.5 }, { ...order, headingDeg: 0.3 })).toBe(false);
    expect(shouldSendOrder({ ...order, headingDeg: 359.5 }, { ...order, headingDeg: 1 })).toBe(true);
  });

  it('sends an active stop through sail changes and clears it when held', () => {
    const stopAt = { x: 120, z: -150 };
    const next = helmOrder(reading({ stopAt }));
    expect(next.stopAt).toEqual(stopAt);
    expect(helmOrder(reading({ stopAt, sails: 'reefed' })).stopAt).toEqual(stopAt);
    expect(helmOrder(reading({ stopAt, held: true })).stopAt).toBeUndefined();
    expect(shouldSendOrder(order, next)).toBe(true);
    expect(shouldSendOrder(next, order)).toBe(true);
    expect(shouldSendOrder(next, { ...next, stopAt: { ...stopAt } })).toBe(false);
  });

  it('always sends a new sail setting or oar order', () => {
    expect(shouldSendOrder(order, { ...order, sails: 'reefed' })).toBe(true);
    expect(shouldSendOrder(order, { ...order, rowing: true })).toBe(true);
  });

  it('sends nothing for a steady helm over many frames', () => {
    let last = null as ReturnType<typeof helmOrder> | null;
    let sent = 0;
    for (let frame = 0; frame < 600; frame++) {
      // Heading wanders ±0.3° around 90° as the ship yaws on the swell.
      const next = helmOrder(reading({ headingRad: deg(90 + 0.3 * Math.sin(frame / 7)) }));
      if (shouldSendOrder(last, next)) {
        last = next;
        sent++;
      }
    }
    expect(sent).toBe(1);
  });
});
