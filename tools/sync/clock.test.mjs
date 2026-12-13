import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ClockEstimator } from './clock.mjs';

test('no samples means no offset', () => {
  const clock = new ClockEstimator();
  assert.equal(clock.offsetMs, 0);
  assert.equal(clock.rttMs, null);
  assert.equal(clock.serverNow(1000), 1000);
});

test('the lowest round trip sets the offset', () => {
  const clock = new ClockEstimator();
  // Server runs 5000 ms ahead. The slow sample was delayed on the way out only.
  clock.addSample(1000, 6000 + 180, 1200); // rtt 200, apparent offset 5080
  clock.addSample(2000, 7000 + 10, 2020); // rtt 20, offset 5000
  clock.addSample(3000, 8000 + 50, 3300); // rtt 300, offset 4900
  assert.equal(clock.rttMs, 20);
  assert.equal(clock.offsetMs, 5000);
  assert.equal(clock.serverNow(4000), 9000);
});

test('the estimate error is at most half the best round trip', () => {
  const clock = new ClockEstimator();
  const trueOffset = -123456;
  for (const [out, back] of [[40, 5], [3, 30], [12, 9], [60, 60]]) {
    const sent = 10_000;
    clock.addSample(sent, sent + out + trueOffset, sent + out + back);
  }
  assert.ok(Math.abs(clock.offsetMs - trueOffset) <= clock.rttMs / 2);
});

test('old samples fall out of the window and bad ones are ignored', () => {
  const clock = new ClockEstimator(3);
  clock.addSample(0, 100, 2); // best, but about to be dropped
  clock.addSample(10, 500, 60);
  clock.addSample(20, 500, 70);
  clock.addSample(30, 500, 80);
  clock.addSample(40, Number.NaN, 41);
  clock.addSample(50, 500, 45);
  assert.equal(clock.sampleCount, 3);
  assert.equal(clock.rttMs, 50);
  assert.equal(clock.offsetMs, 500 - 55);
});

test('equal round trips prefer the most recent sample', () => {
  const clock = new ClockEstimator();
  clock.addSample(0, 1000, 10);
  clock.addSample(100, 1200, 110);
  assert.equal(clock.offsetMs, 1200 - 105);
});
