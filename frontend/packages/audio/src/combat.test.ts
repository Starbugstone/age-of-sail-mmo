import { expect, it, vi } from 'vitest';
import { impacts, playImpact } from './combat';
import { createSeaAudio } from './seaAudio';
import { SAILING_SOUNDS } from './sounds';

it('waits until a voyage approaches the hunt to fetch creature audio once, without starting playback', () => {
  const fetch = vi.fn(async (_url: string) => new Response(new ArrayBuffer(0)));
  vi.stubGlobal('fetch', fetch);
  const sea = createSeaAudio({ assetBaseUrl: '/sound/', kraken: false });
  try {
    const files = SAILING_SOUNDS.filter((s) => s.kind.startsWith('kraken-')).map((s) => '/sound/' + s.file);
    expect(sea.status().total).toBe(SAILING_SOUNDS.length - files.length);
    expect(fetch).not.toHaveBeenCalled();
    sea.primeKraken();
    sea.primeKraken();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(files);
    expect(sea.status()).toMatchObject({ recordings: 'off', total: SAILING_SOUNDS.length });
    expect(sea.started).toBe(false);
  } finally {
    sea.dispose();
    vi.unstubAllGlobals();
  }
});

it('ignores a hunt notification or sound gesture arriving after the voyage has closed', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  try {
    const sea = createSeaAudio({ assetBaseUrl: '/sound/', kraken: false });
    sea.dispose();
    sea.primeKraken();
    sea.start();
    expect(fetch).not.toHaveBeenCalled();
    expect(sea.started).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('joins a delayed surf layer once while the original voyage sounds are still loading', async () => {
  vi.useFakeTimers();
  const start = vi.fn();
  const connect = (to: AudioNode) => to;
  const fetch = vi.fn(async (url: string) => {
    await new Promise((resolve) => setTimeout(resolve, url.endsWith('kraken-curl.mp3') ? 100 : 20));
    return new Response(new ArrayBuffer(1));
  });
  vi.stubGlobal('fetch', fetch);
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running';
      currentTime = 0;
      sampleRate = 8;
      close = vi.fn();
      createBuffer = () => ({ getChannelData: () => new Float32Array(64), copyToChannel: vi.fn(), duration: 1 });
      decodeAudioData = this.createBuffer;
      createBufferSource = () => ({ playbackRate: {}, connect, start, stop: vi.fn() });
      createOscillator = () => ({ frequency: {}, connect, start: vi.fn(), stop: vi.fn() });
      createGain = () => ({ gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect });
      createStereoPanner = () => ({ connect });
      createDynamicsCompressor = () => ({ connect });
      createBiquadFilter = () => ({ frequency: {}, Q: {}, connect });
    },
  );
  const sounds = SAILING_SOUNDS.filter((s) => ['creak-2.mp3', 'kraken-curl.mp3'].includes(s.file));
  const sea = createSeaAudio({ assetBaseUrl: '/sound/', sounds, kraken: false });
  try {
    sea.start();
    start.mockClear();
    sea.primeKraken();
    sea.primeKraken();
    sea.impact('kraken-lift');
    await vi.advanceTimersByTimeAsync(20);
    expect(sea.status()).toMatchObject({ recordings: 'loading', loaded: 1, total: 2 });
    expect(start).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(80);
    expect(sea.status()).toMatchObject({ recordings: 'ready', loaded: 2 });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenCalledOnce();
    const [, offset, , rate] = impacts['kraken-lift'][0];
    expect(start.mock.calls[0]![1]).toBeCloseTo(offset + 0.1 * rate);
  } finally {
    sea.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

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

it('keeps the calls clear of the hit and uses only dedicated surf for the Kraken’s water cues', () => {
  const clips = new Map(SAILING_SOUNDS.filter((s) => s.kind.startsWith('kraken-')).map((s) => [s.file, s]));
  const waves = new Set(['kraken-breach', 'kraken-strike', 'kraken-lift', 'kraken-dive']);
  const used = new Set<string>();
  for (const [effect, layers] of Object.entries(impacts)) {
    for (const [file, offset, duration, rate, , delay] of layers) {
      const clip = clips.get(file);
      expect(!!clip, effect).toBe(effect.startsWith('kraken-'));
      if (!clip) continue;
      used.add(file);
      // Changing the pass speed scales both clocks together.
      expect(offset + duration * rate, file).toBeLessThanOrEqual(clip.trim!.duration);
      expect(clip.kind, effect).toBe(waves.has(effect) ? 'kraken-water' : 'kraken-voice');
      if (clip.kind === 'kraken-voice') expect(delay + duration, effect).toBeLessThan(17.45 - 15.12);
    }
  }
  expect(used).toEqual(new Set(clips.keys()));
});

it('hits at the first contact and keeps the falling water audible after the arm lifts', () => {
  const ramps = vi.fn();
  const start = vi.fn();
  const clock = {
    currentTime: 0,
    createBufferSource: () => ({ playbackRate: {}, connect: (node: AudioNode) => node, start, stop: vi.fn() }),
    createGain: () => ({ gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: ramps }, connect: vi.fn() }),
  };
  const clips = new Map(impacts['kraken-strike'].map(([file]) => [file, {} as AudioBuffer]));
  expect(playImpact(clock as unknown as BaseAudioContext, {} as AudioNode, clips, 'kraken-strike')).toBe(true);
  expect(start.mock.calls[0]![0]).toBe(0);
  expect(ramps.mock.calls[0]![1]).toBeLessThan(0.01);
  expect(ramps.mock.calls.some(([level, time]) => level === 0 && time > 2)).toBe(true);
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
