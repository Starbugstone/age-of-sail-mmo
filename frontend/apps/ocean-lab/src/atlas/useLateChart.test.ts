import { expect, it, vi } from 'vitest';
import { useLateChart } from './useLateChart';

const settle = () => new Promise((resolve) => setTimeout(resolve));

it('opens once when the files come, however often the key is pressed', async () => {
  let arrive = () => {};
  const load = vi.fn(() => new Promise<void>((resolve) => (arrive = resolve)));
  const open = vi.fn();
  const chart = useLateChart(load, open);
  expect(chart.ready()).toBe(false);
  expect(chart.ready()).toBe(false);
  expect(chart.notice.value).toMatch(/Unrolling/);
  arrive();
  await settle();
  expect(load).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledOnce();
  expect(chart.notice.value).toBe('');
  expect(chart.ready()).toBe(true);
});

it('says so when a file fails, and the next press tries again', async () => {
  const load = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue(undefined);
  const open = vi.fn();
  const chart = useLateChart(load, open);
  chart.ready();
  await settle();
  expect(open).not.toHaveBeenCalled();
  expect(chart.notice.value).toMatch(/did not load.*open it again/);
  chart.ready();
  await settle();
  expect(open).toHaveBeenCalledOnce();
  expect(chart.notice.value).toBe('');
});

it('gives up on a late file, and does not open by itself once it comes', async () => {
  let arrive = () => {};
  const open = vi.fn();
  const chart = useLateChart(
    () => new Promise<void>((resolve) => (arrive = resolve)),
    open,
    () => Promise.resolve(),
  );
  chart.ready();
  await settle();
  expect(chart.notice.value).toMatch(/did not load/);
  arrive();
  await settle();
  expect(open).not.toHaveBeenCalled();
});

it('takes the note away once it has been read', async () => {
  vi.useFakeTimers();
  const chart = useLateChart(() => Promise.reject(Error('offline')), vi.fn());
  chart.ready();
  await vi.advanceTimersByTimeAsync(1000);
  expect(chart.notice.value).toMatch(/did not load/);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(chart.notice.value).toBe('');
  vi.useRealTimers();
});

it('leaves the second note as long as the first', async () => {
  vi.useFakeTimers();
  const chart = useLateChart(vi.fn(), vi.fn());
  chart.failed('log');
  await vi.advanceTimersByTimeAsync(8000);
  chart.failed('log');
  await vi.advanceTimersByTimeAsync(8000);
  expect(chart.notice.value).toMatch(/log did not load/);
  await vi.advanceTimersByTimeAsync(3000);
  expect(chart.notice.value).toBe('');
  vi.useRealTimers();
});
