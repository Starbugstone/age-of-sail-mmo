import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PlanStream, comparePlanKeys, evaluatePlan, headingGapDeg, planGapAt, planProblems, viewGap } from './plan.mjs';

const fixture = JSON.parse(readFileSync(new URL('../../shared/data/sailing/trajectory-parity.json', import.meta.url), 'utf8'));
const T0 = 1797163200000;
const straight = (extra = {}) => ({ epoch: 1, rev: 1, t0: T0, start: { x: 0, z: 0, h: 0, v: 5 }, legs: [{ ms: 10000, w: 0, vt: 5, tau: 4, s: 2 }], endMs: T0 + 10000, ...extra });

test('the copied evaluator matches the shared parity fixture within 1e-6 m', () => {
  let samples = 0;
  for (const c of fixture.cases) {
    for (const s of c.samples) {
      const e = evaluatePlan(c.plan, s.tMs);
      assert.ok(Math.abs(e.x - s.x) < 1e-6 && Math.abs(e.z - s.z) < 1e-6, `${c.name} @${s.tMs}`);
      assert.ok(Math.abs(e.h - s.h) < 1e-9 && Math.abs(e.v - s.v) < 1e-9, `${c.name} @${s.tMs} heading or speed`);
      assert.equal(e.moving, s.moving);
      samples += 1;
    }
  }
  assert.ok(fixture.cases.length >= 7 && samples >= 100);
});

test('a plan never runs past its end', () => {
  const end = evaluatePlan(straight(), T0 + 10000);
  assert.deepEqual(evaluatePlan(straight(), T0 + 99000), end);
  assert.equal(end.moving, false);
  assert.equal(end.v, 0);
  assert.ok(Math.abs(end.z - 100) < 1e-9);
});

test('heading gap wraps past north', () => {
  assert.ok(Math.abs(headingGapDeg(0.01, 2 * Math.PI - 0.01) - (0.02 * 180) / Math.PI) < 1e-9);
  assert.ok(Math.abs(headingGapDeg(0, Math.PI) - 180) < 1e-9);
});

test('plans order by epoch then revision', () => {
  assert.ok(comparePlanKeys({ epoch: 2, rev: 1 }, { epoch: 1, rev: 99 }) > 0);
  assert.ok(comparePlanKeys({ epoch: 2, rev: 3 }, { epoch: 2, rev: 4 }) < 0);
  assert.equal(comparePlanKeys({ epoch: 2, rev: 3 }, { epoch: 2, rev: 3 }), 0);
});

test('a clock disagreement shows up as distance along the track', () => {
  const gap = viewGap(straight(), T0 + 5000, straight(), T0 + 5100);
  assert.ok(Math.abs(gap.m - 1) < 1e-9, `${gap.m}`); // 5 m/s × scale 2 × 0.1 s
  assert.equal(gap.deg, 0);
});

test('a plan stream reports the correction at a switch and rejects older plans', () => {
  const stream = new PlanStream();
  assert.equal(stream.accept(straight(), T0).kind, 'first');
  assert.equal(stream.accept(straight(), T0 + 100).kind, 'same');
  // The server turned the ship 90° to starboard at T0 + 2 s; the viewer hears about it at T0 + 5 s.
  const at2s = evaluatePlan(straight(), T0 + 2000);
  const turned = straight({ rev: 2, t0: T0 + 2000, start: { ...at2s, h: Math.PI / 2 }, endMs: T0 + 12000 });
  const result = stream.accept(turned, T0 + 5000);
  assert.equal(result.kind, 'newer');
  assert.ok(result.change.atT0.m < 1e-9);
  assert.ok(Math.abs(result.change.atReceipt.m - Math.hypot(30, 30)) < 1e-6, `${result.change.atReceipt.m}`);
  assert.ok(Math.abs(result.change.atReceipt.deg - 90) < 1e-9);
  assert.equal(result.change.ageMs, 3000);
  assert.deepEqual(planGapAt(straight(), turned, T0 + 2000).m < 1e-9, true);

  assert.equal(stream.accept(straight(), T0 + 6000).kind, 'regressed');
  assert.equal(stream.plan.rev, 2);
  assert.equal(stream.accept({ ...turned, t0: turned.t0 + 1 }, T0 + 6000).kind, 'mutated');
  assert.equal(stream.accept(straight({ epoch: 2, rev: 0 }), T0 + 7000).kind, 'newer');
  assert.deepEqual(stream.violations.map((v) => v.kind), ['regressed', 'mutated']);
  assert.equal(stream.switches.length, 2);
});

test('plan problems name a wrong end time and bad legs', () => {
  assert.deepEqual(planProblems(straight()), []);
  assert.equal(planProblems(straight({ endMs: T0 + 9999 })).length, 1);
  assert.equal(planProblems(straight({ legs: [{ ms: 0, w: 0, vt: 1, tau: 0, s: 1 }], endMs: T0 })).length, 2);
  assert.deepEqual(planProblems(null), ['not a plan']);
});
