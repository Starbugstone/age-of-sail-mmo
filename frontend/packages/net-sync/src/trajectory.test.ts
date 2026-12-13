import parity from '@shared/data/sailing/trajectory-parity.json';
import { describe, expect, it } from 'vitest';
import { angleDelta } from './angles';
import { makePlan, T0 } from './testing';
import { evaluatePlan, planEndMs } from './trajectory';

describe('evaluatePlan', () => {
  it('replays the shared parity fixture', () => {
    expect(parity.cases.length).toBeGreaterThan(0);
    let samples = 0;
    for (const c of parity.cases) {
      expect(planEndMs(c.plan), c.name).toBe(c.plan.endMs);
      for (const s of c.samples) {
        const label = `${c.name} @${s.tMs - c.plan.t0}`;
        const e = evaluatePlan(c.plan, s.tMs);
        expect(Math.abs(e.x - s.x), label).toBeLessThan(1e-6);
        expect(Math.abs(e.z - s.z), label).toBeLessThan(1e-6);
        expect(Math.abs(angleDelta(s.h, e.h)), label).toBeLessThan(1e-9);
        expect(Math.abs(e.v - s.v), label).toBeLessThan(1e-9);
        expect(e.moving, label).toBe(s.moving);
        samples += 1;
      }
    }
    expect(samples).toBeGreaterThan(50);
  });

  const turnThenCruise = makePlan({
    start: { x: 400, z: -200, h: 0.07516, v: 4.4 },
    legs: [
      { ms: 900, w: -0.25, vt: 4.1, tau: 13, s: 1.35 },
      { ms: 900, w: -0.25, vt: 3.2, tau: 13, s: 1.35 },
      { ms: 28200, w: 0, vt: 4.9, tau: 4.4, s: 4.3 },
    ],
  });

  it('is continuous across leg boundaries', () => {
    for (const boundary of [900, 1800]) {
      const before = evaluatePlan(turnThenCruise, T0 + boundary - 1);
      const at = evaluatePlan(turnThenCruise, T0 + boundary);
      const after = evaluatePlan(turnThenCruise, T0 + boundary + 1);
      // 1 ms at under 5 m/s and a travel scale of 4.3 is about 2 cm.
      expect(Math.hypot(at.x - before.x, at.z - before.z)).toBeLessThan(0.025);
      expect(Math.hypot(after.x - at.x, after.z - at.z)).toBeLessThan(0.025);
      expect(Math.abs(angleDelta(before.h, at.h))).toBeLessThan(0.001);
      expect(Math.abs(angleDelta(at.h, after.h))).toBeLessThan(0.001);
      expect(Math.abs(after.v - before.v)).toBeLessThan(0.001);
    }
  });

  it('holds the start pose before t0', () => {
    const early = evaluatePlan(turnThenCruise, T0 - 60_000);
    expect(early).toEqual({ ...turnThenCruise.start, moving: true });
  });

  it('holds the final pose at rest from the end on and never extrapolates', () => {
    const end = turnThenCruise.endMs;
    const justBefore = evaluatePlan(turnThenCruise, end - 1);
    const atEnd = evaluatePlan(turnThenCruise, end);
    const later = evaluatePlan(turnThenCruise, end + 3_600_000);
    expect(justBefore.moving).toBe(true);
    expect(justBefore.v).toBeGreaterThan(4);
    expect(atEnd.moving).toBe(false);
    expect(atEnd.v).toBe(0);
    expect(later).toEqual(atEnd);
    expect(Math.hypot(atEnd.x - justBefore.x, atEnd.z - justBefore.z)).toBeLessThan(0.025);
  });

  it('does not modify the plan', () => {
    const copy = structuredClone(turnThenCruise);
    evaluatePlan(turnThenCruise, T0 + 5000);
    expect(turnThenCruise).toEqual(copy);
  });
});
