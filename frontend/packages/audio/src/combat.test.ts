import { expect, it, vi } from 'vitest';
import { impacts, playImpact } from './combat';
import { SAILING_SOUNDS } from './sounds';

it('builds short, distinct combat effects entirely from the credited library', () => {
  const files = new Set(SAILING_SOUNDS.map((s) => s.file));
  for (const layers of Object.values(impacts)) {
    expect(layers.length).toBeLessThanOrEqual(5);
    for (const [file, start, duration, rate, gain, delay] of layers) {
      expect(files.has(file)).toBe(true);
      expect(Math.min(start, duration, rate, gain)).toBeGreaterThan(0);
      expect(delay + duration).toBeLessThan(3);
    }
  }
});

it('keeps the Kraken’s calls inside the recorded breaths and leaves room for the hit', () => {
  const voices = SAILING_SOUNDS.filter((s) => s.kind === 'kraken-voice');
  const lengths = new Map(voices.map((s) => [s.file, s.trim!.duration]));
  const used = new Set<string>();
  for (const [effect, layers] of Object.entries(impacts)) {
    for (const [file, offset, duration, rate, , delay] of layers) {
      expect(lengths.has(file)).toBe(effect.startsWith('kraken-'));
      if (!lengths.has(file)) continue;
      used.add(file);
      // Changing the pass speed scales both clocks together.
      expect(offset + duration * rate, file).toBeLessThanOrEqual(lengths.get(file)!);
      expect(delay + duration, effect).toBeLessThan(17.45 - 15.12);
    }
  }
  expect(used).toEqual(new Set(lengths.keys()));
});

it('joins a partly decoded call at its current pitch and offset without moving the end of the breath', () => {
  const start = vi.fn();
  const stop = vi.fn();
  const bus = {} as AudioNode;
  const clock = {
    currentTime: 10,
    createBufferSource: () => ({ playbackRate: {}, connect: (node: AudioNode) => node, start, stop }),
    createGain: () => ({ gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn() }),
  };
  const pace = 1.2;
  const clips = new Map<string, AudioBuffer>([['kraken-throat.mp3', {} as AudioBuffer]]);
  const played = new Set<number>();
  const resume = (elapsed: number) => {
    clock.currentTime = 10 + elapsed;
    return playImpact(clock as unknown as BaseAudioContext, bus, clips, 'kraken-call', pace, 1, { elapsed, played });
  };
  expect(resume(0)).toBe(false);
  expect(start).toHaveBeenCalledExactlyOnceWith(10 + 0.08 / pace, 0.012);
  clips.set('kraken-rattle.mp3', {} as AudioBuffer);
  clips.set('kraken-bark.mp3', {} as AudioBuffer);
  expect(resume(0.15)).toBe(true);
  expect(start).toHaveBeenNthCalledWith(2, 10.15, 0.14 + 0.15 * 1.08 * pace);
  expect(stop.mock.calls[1]![0]).toBeCloseTo(10 + 2.11 / pace);
  expect(start.mock.calls[2]![0]).toBeCloseTo(10 + 0.28 / pace);
  expect(resume(0.2)).toBe(true);
  expect(start).toHaveBeenCalledTimes(3);
});
