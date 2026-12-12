import { expect, it } from 'vitest';
import { contactMotion, contactSide } from './contactMotion';
const pose = { pos: { x: 0, z: 0 }, headingRad: 0, pitchRad: 0, rollRad: 0, heaveM: 0 };
const event = { sequence: 1, timeSec: 20, kind: 'collision' as const, side: 1 };
it('responds to contact side and settles without changing course or position', () => {
  const side = contactSide(pose.pos, 0, { x: -5, z: 0 });
  expect(side).toBe(-1);
  const a = contactMotion(pose, [event], 20.2, false);
  const b = contactMotion(pose, [{ ...event, side }], 20.2, false);
  expect(a.rollRad).toBeGreaterThan(0);
  expect(a.rollRad).toBe(-b.rollRad);
  expect(a.pos).toBe(pose.pos);
  expect(a.headingRad).toBe(0);
  expect(contactMotion(pose, [event], 20.2, true)).toBe(pose);
  expect(contactMotion(pose, [event], 24, false)).toBe(pose);
  for (let i = 0; i < 400; i++) {
    const p = contactMotion(pose, [event], 20 + i / 100, false);
    expect(Math.abs(p.heaveM)).toBeLessThan(0.12);
    expect(Math.abs(p.rollRad)).toBeLessThan(0.085);
    expect(Math.abs(p.pitchRad)).toBeLessThan(0.055);
  }
});

it('keeps the previous displacement through refloat and a second contact', () => {
  const next = { ...event, timeSec: 20.3, sequence: 2 };
  const before = contactMotion(pose, [event], 20.3, false);
  expect(contactMotion(pose, [event, next], 20.3, false)).toEqual(before);
  expect(contactMotion(pose, [event, { ...next, kind: 'refloat' }], 20.3, false)).toEqual(before);
  expect(contactMotion(pose, [event, next], 20.4, false).heaveM).not.toEqual(
    contactMotion(pose, [event], 20.4, false).heaveM,
  );
});
