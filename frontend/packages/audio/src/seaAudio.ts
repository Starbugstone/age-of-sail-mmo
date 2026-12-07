/**
 * Procedural sailing ambience with Web Audio: wind, open-sea wash, bow wash, shore surf, canvas
 * and hull creaks. Fully synthesised, so there are no third-party recordings to license.
 * Placeholder quality: recorded, licensed layers can replace individual voices later without
 * changing the update() inputs.
 */
import { layerLevels, type SoundConditions } from './levels';

export interface SeaAudio {
  /** Must be called from a user gesture (browser autoplay policy). Safe to call repeatedly. */
  start(): void;
  /** Call at a modest rate (e.g. 10 Hz); parameters glide smoothly. */
  update(conditions: SoundConditions): void;
  setVolume(volume01: number): void;
  setMuted(muted: boolean): void;
  readonly started: boolean;
  dispose(): void;
}

const GLIDE_SEC = 0.6;

function noiseBuffer(ctx: AudioContext, seconds: number, colour: 'white' | 'pink' | 'brown'): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    if (colour === 'white') data[i] = white * 0.5;
    else if (colour === 'pink') {
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.11;
    } else {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
  }
  // Cross-fade the loop seam.
  const fade = Math.min(2048, Math.floor(length / 8));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    data[i] = data[i]! * t + data[length - fade + i]! * (1 - t);
  }
  return buffer;
}

export function createSeaAudio(): SeaAudio {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let volume = 0.6;
  let muted = false;
  let creakTimer: ReturnType<typeof setTimeout> | null = null;
  let creakRate = 0.1;
  const gains: Record<'wind' | 'sea' | 'bowWash' | 'surf' | 'canvas', GainNode | null> = {
    wind: null,
    sea: null,
    bowWash: null,
    surf: null,
    canvas: null,
  };
  let windFilter: BiquadFilterNode | null = null;
  const sources: AudioScheduledSourceNode[] = [];

  const loop = (buffer: AudioBuffer, ...chain: AudioNode[]): void => {
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    let node: AudioNode = src;
    for (const next of chain) {
      node.connect(next);
      node = next;
    }
    src.start(0, Math.random() * buffer.duration);
    sources.push(src);
  };

  const lfo = (target: AudioParam, rateHz: number, depth: number): void => {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const amount = ctx.createGain();
    osc.frequency.value = rateHz;
    amount.gain.value = depth;
    osc.connect(amount).connect(target);
    osc.start();
    sources.push(osc);
  };

  const scheduleCreak = (): void => {
    if (!ctx || !master) return;
    const wait = (-Math.log(1 - Math.random()) / Math.max(0.02, creakRate)) * 1000;
    creakTimer = setTimeout(() => {
      creak();
      scheduleCreak();
    }, wait);
  };

  const creak = (): void => {
    if (!ctx || !master || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    const f = 70 + Math.random() * 90;
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.linearRampToValueAtTime(f * (0.8 + Math.random() * 0.5), t + 0.5);
    filter.type = 'bandpass';
    filter.frequency.value = 500 + Math.random() * 500;
    filter.Q.value = 6;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.05 + Math.random() * 0.05, t + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6 + Math.random() * 0.4);
    osc.connect(filter).connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + 1.1);
  };

  const build = (): void => {
    const c = new AudioContext();
    ctx = c;
    master = c.createGain();
    master.gain.value = muted ? 0 : volume;
    const comp = c.createDynamicsCompressor();
    master.connect(comp).connect(c.destination);

    for (const key of Object.keys(gains) as Array<keyof typeof gains>) {
      const g = c.createGain();
      g.gain.value = 0;
      g.connect(master);
      gains[key] = g;
    }
    const pink = noiseBuffer(c, 6, 'pink');
    const brown = noiseBuffer(c, 8, 'brown');
    const white = noiseBuffer(c, 4, 'white');

    windFilter = c.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.Q.value = 0.8;
    loop(pink, windFilter, gains.wind!);
    lfo(windFilter.frequency, 0.13, 120);

    const seaFilter = c.createBiquadFilter();
    seaFilter.type = 'lowpass';
    seaFilter.frequency.value = 520;
    const swell = c.createGain();
    swell.gain.value = 0.75;
    loop(brown, seaFilter, swell, gains.sea!);
    lfo(swell.gain, 0.11, 0.25);

    const washFilter = c.createBiquadFilter();
    washFilter.type = 'highpass';
    washFilter.frequency.value = 900;
    loop(white, washFilter, gains.bowWash!);

    const surfFilter = c.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 1400;
    const surfSwell = c.createGain();
    surfSwell.gain.value = 0.6;
    loop(pink, surfFilter, surfSwell, gains.surf!);
    lfo(surfSwell.gain, 0.09, 0.4);

    const canvasFilter = c.createBiquadFilter();
    canvasFilter.type = 'bandpass';
    canvasFilter.frequency.value = 240;
    canvasFilter.Q.value = 2.5;
    const flutter = c.createGain();
    flutter.gain.value = 0.7;
    loop(white, canvasFilter, flutter, gains.canvas!);
    lfo(flutter.gain, 3.1, 0.3);

    scheduleCreak();
  };

  const glide = (param: AudioParam | undefined, value: number): void => {
    if (!ctx || !param) return;
    param.setTargetAtTime(value, ctx.currentTime, GLIDE_SEC / 3);
  };

  return {
    get started() {
      return ctx !== null;
    },
    start() {
      if (!ctx) build();
      if (ctx?.state === 'suspended') void ctx.resume();
    },
    update(conditions) {
      if (!ctx) return;
      const l = layerLevels(conditions);
      glide(gains.wind?.gain, l.wind);
      glide(windFilter?.frequency, l.windPitchHz);
      glide(gains.sea?.gain, l.sea);
      glide(gains.bowWash?.gain, l.bowWash);
      glide(gains.surf?.gain, l.surf);
      glide(gains.canvas?.gain, l.canvas);
      creakRate = l.creakRate;
    },
    setVolume(v) {
      volume = Math.min(1, Math.max(0, v));
      glide(master?.gain, muted ? 0 : volume);
    },
    setMuted(m) {
      muted = m;
      glide(master?.gain, muted ? 0 : volume);
    },
    dispose() {
      if (creakTimer) clearTimeout(creakTimer);
      for (const s of sources) s.stop();
      sources.length = 0;
      void ctx?.close();
      ctx = null;
    },
  };
}
