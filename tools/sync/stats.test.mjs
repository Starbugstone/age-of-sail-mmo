import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Metrics, percentile, seededRandom, summarize } from './stats.mjs';

test('percentile interpolates and ignores input order', () => {
  const values = [40, 10, 30, 20];
  assert.equal(percentile(values, 0), 10);
  assert.equal(percentile(values, 50), 25);
  assert.equal(percentile(values, 100), 40);
  assert.ok(Math.abs(percentile(values, 95) - 38.5) < 1e-9);
  assert.equal(percentile([7], 95), 7);
  assert.ok(Number.isNaN(percentile([], 50)));
  assert.deepEqual(values, [40, 10, 30, 20]);
});

test('summarize handles empty and rounds', () => {
  assert.deepEqual(summarize([]), { n: 0, min: null, p50: null, p95: null, max: null, mean: null });
  assert.deepEqual(summarize([1, 2, 4], 1), { n: 3, min: 1, p50: 2, p95: 3.8, max: 4, mean: 2.3 });
});

test('metrics group latencies by endpoint and errors by status and code', () => {
  const metrics = new Metrics();
  metrics.record('sync', 10, 200);
  metrics.record('sync', 30, 200);
  metrics.record('sync', 5, 429, null);
  metrics.record('intent', 8, 409, 'superseded');
  metrics.record('intent', 9, 0, 'network');
  metrics.bump('planWrites');
  metrics.bump('planWrites', 2);
  const report = metrics.report();
  assert.equal(report.requests, 5);
  assert.equal(report.latencyMs.sync.n, 3);
  assert.equal(report.latencyMs.sync.max, 30);
  assert.deepEqual(report.errors, { 'intent 0 network': 1, 'intent 409 superseded': 1, 'sync 429 -': 1 });
  assert.deepEqual(report.counters, { planWrites: 3 });
});

test('the seeded generator repeats and stays in [0, 1)', () => {
  const a = seededRandom(42);
  const b = seededRandom(42);
  const first = Array.from({ length: 200 }, () => a());
  assert.deepEqual(first, Array.from({ length: 200 }, () => b()));
  assert.ok(first.every((v) => v >= 0 && v < 1));
  assert.notEqual(seededRandom(43)(), first[0]);
});
