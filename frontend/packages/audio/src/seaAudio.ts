/**
 * Sailing ambience with Web Audio.
 *
 * Recorded loops (sea, wind, bow wash, surf, rain, crickets) and randomly chosen one-shots (creaks,
 * hull groans, canvas, gulls, thunder, a town's bell and dogs) are listed in sounds.ts and loaded lazily once start() runs from
 * the first user gesture. Until a recording has decoded, or if it fails to load, the synthesised
 * voices (noise and oscillators) play that layer instead, so the lab never goes silent or throws.
 *
 * Graph: layer voices -> ambient bus | effects bus -> master (volume, mute) -> compressor -> out.
 * update() writes into preallocated objects and only moves AudioParams; one-shots run on a 4 Hz
 * timer and reuse a fixed pool of gain/pan voices (only the buffer source is created per event).
 */
import { clamp } from '@aos/contracts';
import { emptyLayerLevels, writeLayerLevels, type LayerLevels, type SoundConditions } from './levels';
import {
  LATE_KINDS,
  LOOP_KINDS,
  ONE_SHOT_KINDS,
  SAILING_SOUNDS,
  type AnchorSound,
  type DeckSound,
  type LoopKind,
  type OneShotKind,
  type SoundFile,
} from './sounds';

import { playImpact, type Impact } from './combat';
import { breathGain, clapOf, type Breath } from './shoreLife';
export type AudioBus = 'ambient' | 'effects';

export interface SeaAudioOptions {
  /**
   * Directory URL of the recorded files, ending in '/' (the app passes
   * `${import.meta.env.BASE_URL}assets/audio/`). Without it only the synthesised voices play.
   */
  readonly assetBaseUrl?: string;
  /** Fetch the firing and impact transients while the range loads. Playback still needs a gesture. */
  readonly primeGuns?: boolean;
  /** Fetch the creature's calls and water effects early for a sighting, omit them on regular voyages.
   * Left unset in the sound lab, which loads every credited recording. */
  readonly kraken?: boolean;
  /** Browsers can suspend an existing context until another user gesture. */
  readonly onRunningChange?: (running: boolean) => void;
  /** Defaults to the shipped manifest; tests may pass a subset. */
  readonly sounds?: readonly SoundFile[];
}

export interface SeaAudioStatus {
  /** off: not started or no asset URL; loading; ready: all decoded; partial: some failed; failed: none decoded. */
  readonly recordings: 'off' | 'loading' | 'ready' | 'partial' | 'failed';
  readonly loaded: number;
  readonly failed: number;
  readonly total: number;
}

export interface SeaAudioInspection {
  /** The context is running: a gesture has started it and the browser has not suspended it. */
  readonly running: boolean;
  readonly marketLevel: number;
  readonly combatMusic: boolean;
  readonly muted: boolean;
  readonly boil: {
    /** Layer level before the bus and master volumes; 0 with no boil drawn or out of hearing. */
    readonly level: number;
    /** Which voice carries it: the recorded loop, the synthesised stand-in, or neither before start(). */
    readonly voice: 'recorded' | 'synth' | 'off';
    /** Whether anything of it reaches the output: a level, a voice, running and not muted. */
    readonly audible: boolean;
    /** Fish splashes played since start(), and how many recordings of them have decoded. */
    readonly splashes: number;
    readonly splashRecordings: number;
  };
  /** Every layer's level now, and how many animals have been heard to breathe. */
  readonly layers: LayerLevels | null;
  readonly breaths: number;
  /** Average gull calls per second now. */
  readonly gullRate: number;
  /** Gull calls played since start(), and how many recordings of them have decoded. */
  readonly gullCalls: number;
  readonly gullRecordings: number;
}

type TackleSound = DeckSound | 'net-splash' | 'net-haul';
export interface SeaAudio {
  /** Must be called from a user gesture (browser autoplay policy). Safe to call repeatedly. */
  start(): void;
  /** Stops the mixer while nobody can hear or see the game, and starts it again. Saves a phone's battery. */
  rest(resting: boolean): void;
  /** A shared voyage has approached a hunt. Fetch just the missing Kraken
   * recordings, without starting or unmuting the mixer. Safe to repeat. */
  primeKraken(): void;
  /** Call at a modest rate (e.g. 10 Hz); parameters glide smoothly. Allocation-free. */
  update(conditions: SoundConditions): void;
  /** Elapsed simulation seconds in a commanded cue, or null when stopped or paused. */
  setCombat(active: boolean): void;
  setAnchorSound(kind: AnchorSound, elapsed: number | null): void;
  setOarSound(elapsed: number | null): void;
  setNetSound(kind: 'net-splash' | 'net-haul', elapsed: number | null): void;
  /** Match the attack speed and distance when playing a creature call. */
  impact(kind: Impact, pace?: number, strength?: number): void;
  /**
   * One fish of the boil falling back into the water, at the level of the last `update()`; a slash
   * is lighter than a leap. Silent when no boil is heard, when muted, and inside the one-shot's own
   * minimum gap, so it may be called for every fall.
   */
  fishSplash(slash: boolean): void;
  /**
   * The thunder of a drawn flash, heard after the time its sound takes to arrive. `bearing` is where
   * it struck across the view, -1 hard left to 1 hard right. Call once a strike, and set
   * `drawnLightning` in the conditions so that no other thunder rolls.
   */
  thunder(distanceM: number, bearing: number): void;
  /** One whale blowing or dolphin breathing at the surface. Silent out of hearing. */
  breath(kind: Breath, distanceM: number, bearing: number): void;
  /** The crew handling canvas or the helm under load, at once on the captain's order. `strength` is 0 to 1. */
  handle(kind: 'canvas' | 'creak', strength: number): void;
  /** What is sounding, for the verification recipes: not for the frame loop. */
  inspect(): SeaAudioInspection;
  /** Master volume 0..1. */
  setVolume(volume01: number): void;
  setMuted(muted: boolean): void;
  /** Ambient (loops) or effects (one-shots) bus volume 0..1, under the master volume. */
  setBusVolume(bus: AudioBus, volume01: number): void;
  status(): SeaAudioStatus;
  readonly started: boolean;
  dispose(): void;
}

const GLIDE_SEC = 0.6;
/** Weather and places come and go more slowly than the ship answers her helm. */
const WEATHER_GLIDE_SEC = 4;
const TICK_SEC = 0.25;
/** Handling sounds beside the ambient flaps and creaks (levels.ts): heard, never startling. Tuning defaults. */
const HANDLING_GAIN = { canvas: 0.45, creak: 0.35 };

/**
 * Gain trims that bring the normalised recordings (-25..-28 LUFS loops, -21..-26 LUFS one-shots)
 * to a mix level comparable with the synthesised voices. Tuning defaults: set by ear.
 */
const LOOP_TRIM: Record<LoopKind, number> = {
  market: 2,
  'sea-calm': 2.6,
  'sea-rough': 2.4,
  'wind-light': 2.6,
  'wind-strong': 3.1, // the file measures ~3 dB under its -26 LUFS target (gusty, short-term loudness)
  'bow-wash': 2.4,
  surf: 2.2,
  boil: 2.6,
  rain: 2.4,
  insects: 2.6,
};
const ONE_SHOT: Record<
  OneShotKind,
  { trim: number; voices: number; minGapSec: number; detune: number; pan: number; jitter: number }
> = {
  creak: { trim: 1.4, voices: 3, minGapSec: 0.7, detune: 0.08, pan: 0.5, jitter: 0.3 },
  'creak-heavy': { trim: 1.4, voices: 2, minGapSec: 2.5, detune: 0.06, pan: 0.3, jitter: 0.25 },
  canvas: { trim: 1.0, voices: 3, minGapSec: 0.5, detune: 0.07, pan: 0.4, jitter: 0.35 },
  gull: { trim: 1.2, voices: 2, minGapSec: 2, detune: 0.06, pan: 0.85, jitter: 0.4 },
  thunder: { trim: 1.0, voices: 2, minGapSec: 14, detune: 0.1, pan: 0.6, jitter: 0.3 },
  'fish-splash': { trim: 1.5, voices: 3, minGapSec: 0.25, detune: 0.12, pan: 0.7, jitter: 0.35 },
  bell: { trim: 1.1, voices: 1, minGapSec: 25, detune: 0, pan: 0.1, jitter: 0.2 },
  dog: { trim: 1.1, voices: 1, minGapSec: 6, detune: 0.05, pan: 0.3, jitter: 0.5 },
};

interface Voice {
  readonly gain: GainNode;
  readonly pan: StereoPannerNode;
  busyUntil: number;
}

const noiseRate = 48000;
const noiseSec = { pink: 6, brown: 8, white: 4 };
type NoiseColour = keyof typeof noiseSec;
const noises = new Map<NoiseColour, Float32Array<ArrayBuffer>>();

function noise(colour: NoiseColour) {
  const made = noises.get(colour);
  if (made) return made;
  const length = noiseRate * noiseSec[colour];
  const data = new Float32Array(length);
  noises.set(colour, data);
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
  return data;
}

/** Makes the noise ahead of the first key press, which would otherwise wait for it. */
export async function prepareNoise(pause: () => Promise<void>) {
  for (const colour of Object.keys(noiseSec) as NoiseColour[]) {
    await pause();
    noise(colour);
  }
}

function noiseBuffer(ctx: BaseAudioContext, colour: NoiseColour): AudioBuffer {
  const data = noise(colour);
  const buffer = ctx.createBuffer(1, data.length, noiseRate);
  buffer.copyToChannel(data, 0);
  return buffer;
}

/**
 * Loop points that skip MP3 encoder priming and padding if the browser's decoder kept them
 * (Chromium and Firefox drop them using the LAME header; others may not). The prepared loops are
 * continuous ambience, so near-silent samples at either end can only be codec padding.
 */
export function loopBounds(data: Float32Array, sampleRate: number): { startSec: number; endSec: number } {
  const limit = Math.min(4096, data.length >> 2);
  const quiet = 2e-3;
  let start = 0;
  while (start < limit && Math.abs(data[start]!) < quiet) start++;
  let end = data.length;
  while (data.length - end < limit && Math.abs(data[end - 1]!) < quiet) end--;
  return { startSec: start / sampleRate, endSec: end / sampleRate };
}

export function createSeaAudio(options: SeaAudioOptions = {}): SeaAudio {
  const manifest = options.sounds ?? SAILING_SOUNDS;
  const creature = (s: SoundFile) => s.kind.startsWith('kraken-');
  let sounds = options.kraken === false ? manifest.filter((s) => !creature(s)) : manifest;
  async function recording(base: string, file: string) {
    const r = await fetch(base + file);
    if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
    return r.arrayBuffer();
  }
  const primed = new Map<string, Promise<ArrayBuffer | null>>();
  function prime(file: string) {
    if (options.assetBaseUrl === undefined || primed.has(file)) return;
    primed.set(
      file,
      recording(options.assetBaseUrl, file).catch(() => null),
    );
  }
  if (options.primeGuns)
    for (const file of ['canvas-5.mp3', 'thunder-4.mp3', 'anchor-splash.mp3', 'creak-1.mp3']) prime(file);
  if (options.kraken) for (const sound of sounds) if (creature(sound)) prime(sound.file);
  let ctx: AudioContext | null = null;
  let disposed = false;
  let master: GainNode | null = null;
  const buses: Record<AudioBus, GainNode | null> = { ambient: null, effects: null };
  const busVolume: Record<AudioBus, number> = { ambient: 1, effects: 1 };
  let volume = 0.6;
  let muted = false;
  let ticker: ReturnType<typeof setInterval> | null = null;
  const levels = emptyLayerLevels();
  let haveLevels = false;

  // Synthesised fallback voices.
  type SynthLayer = 'wind' | 'sea' | 'bowWash' | 'surf' | 'canvas' | 'boil';
  const synth: Record<SynthLayer, GainNode | null> = {
    wind: null,
    sea: null,
    bowWash: null,
    surf: null,
    canvas: null,
    boil: null,
  };
  let windFilter: BiquadFilterNode | null = null;
  const sources: AudioScheduledSourceNode[] = [];

  // Recorded voices.
  const loopGain: Record<LoopKind, GainNode | null> = {
    market: null,
    'sea-calm': null,
    'sea-rough': null,
    'wind-light': null,
    'wind-strong': null,
    'bow-wash': null,
    surf: null,
    boil: null,
    rain: null,
    insects: null,
  };
  const loopReady: Record<LoopKind, boolean> = {
    market: false,
    'sea-calm': false,
    'sea-rough': false,
    'wind-light': false,
    'wind-strong': false,
    'bow-wash': false,
    surf: false,
    boil: false,
    rain: false,
    insects: false,
  };
  let recordedWindFilter: BiquadFilterNode | null = null;
  let marketFilter: BiquadFilterNode | null = null;
  /** Recordings a voyage has not needed yet. */
  let waiting: readonly SoundFile[] = [];
  let score: { source: AudioBufferSourceNode; gain: GainNode } | undefined;
  let music: AudioBuffer | undefined;
  const clips = new Map<string, AudioBuffer>();
  // The firing order can itself be the gesture that starts Web Audio. Keep only
  // the first report until the attack decodes, never past the closest impact.
  let fireUntil = 0;
  function flushFire() {
    if (!fireUntil || ctx?.state !== 'running' || !buses.effects) return;
    if (pending > 0 && (!clips.has('thunder-4.mp3') || !clips.has('canvas-5.mp3'))) return;
    if (performance.now() < fireUntil && !muted) playImpact(ctx, buses.effects, clips, 'fire');
    fireUntil = 0;
  }
  // The enabling gesture can land on the opening of a call or a wave.
  // Give missing layers a quarter second to join the current cue once.
  let call: { kind: Impact; pace: number; strength: number; at: number; played: Set<number> } | undefined;
  function flushCall() {
    if (!call) return;
    const elapsed = (performance.now() - call.at) / 1000;
    if (elapsed > 0.25) {
      call = undefined;
      return;
    }
    if (ctx?.state !== 'running' || !buses.effects) return;
    const { kind, pace, strength, played } = call;
    if (playImpact(ctx, buses.effects, clips, kind, pace, strength, { elapsed, played }) || pending === 0)
      call = undefined;
  }
  const shots: Record<OneShotKind, AudioBuffer[]> = {
    creak: [],
    'creak-heavy': [],
    canvas: [],
    gull: [],
    thunder: [],
    'fish-splash': [],
    bell: [],
    dog: [],
  };
  const voices: Record<OneShotKind, Voice[]> = {
    creak: [],
    'creak-heavy': [],
    canvas: [],
    gull: [],
    thunder: [],
    'fish-splash': [],
    bell: [],
    dog: [],
  };
  const lastPick: Record<OneShotKind, number> = {
    creak: -1,
    'creak-heavy': -1,
    canvas: -1,
    gull: -1,
    thunder: -1,
    'fish-splash': -1,
    bell: -1,
    dog: -1,
  };
  const nextAllowed: Record<OneShotKind, number> = {
    creak: 0,
    'creak-heavy': 0,
    canvas: 0,
    gull: 0,
    thunder: 0,
    'fish-splash': 0,
    bell: 0,
    dog: 0,
  };
  /** Noise for the breaths of whales and dolphins. */
  let air: AudioBuffer | undefined;
  let breaths = 0;
  let splashes = 0;
  let gullCalls = 0;
  const tackleBuffers = new Map<TackleSound, AudioBuffer>();
  const tackleVoices = new Map<TackleSound, { source: AudioBufferSourceNode; started: number }>();
  let synthCreakNext = 0;
  let loaded = 0;
  let failed = 0;
  let pending = 0;

  const glide = (param: AudioParam | null | undefined, value: number, sec = GLIDE_SEC): void => {
    if (!ctx || !param) return;
    param.setTargetAtTime(value, ctx.currentTime, sec / 3);
  };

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

  const synthCreak = (): void => {
    if (!ctx || !buses.effects) return;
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
    osc.connect(filter).connect(gain).connect(buses.effects);
    osc.start(t);
    osc.stop(t + 1.1);
  };

  /** Plays one recording of `kind`, never the same one twice running, on a free pooled voice. */
  const playShot = (kind: OneShotKind, gain: number, panAt = 0, panSpread = ONE_SHOT[kind].pan): void => {
    const c = ctx;
    const list = shots[kind];
    if (!c || list.length === 0) return;
    const now = c.currentTime;
    const voice = voices[kind].find((v) => v.busyUntil <= now);
    if (!voice) return; // voice budget reached: skip rather than cut a sound off
    let pick = Math.floor(Math.random() * (list.length > 1 ? list.length - 1 : 1));
    if (list.length > 1 && pick >= lastPick[kind]) pick++;
    lastPick[kind] = pick;
    const buffer = list[pick]!;
    const tune = ONE_SHOT[kind];
    const rate = 1 + (Math.random() * 2 - 1) * tune.detune;
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    voice.gain.gain.setValueAtTime(gain * tune.trim * (1 - tune.jitter * Math.random()), now);
    voice.pan.pan.setValueAtTime(clamp(panAt + (Math.random() * 2 - 1) * panSpread, -1, 1), now);
    src.connect(voice.gain);
    src.onended = () => src.disconnect();
    src.start(now);
    const length = buffer.duration / rate;
    voice.busyUntil = now + length;
    nextAllowed[kind] = now + tune.minGapSec + 0.5 * length;
  };

  const shotRate = (kind: OneShotKind): number => {
    switch (kind) {
      case 'creak':
        return levels.creakRate;
      case 'creak-heavy':
        return levels.heavyCreakRate;
      case 'canvas':
        return levels.canvasFlapRate;
      case 'gull':
        return levels.gullRate;
      case 'thunder':
        return levels.thunderRate;
      case 'fish-splash':
        return 0; // played by fishSplash(), on the fall of a drawn fish
      case 'bell':
        return levels.bellRate;
      case 'dog':
        return levels.dogRate;
    }
  };
  const shotGain = (kind: OneShotKind): number => {
    switch (kind) {
      case 'creak':
      case 'creak-heavy':
        return levels.creakGain;
      case 'canvas':
        return levels.canvasFlapGain;
      case 'gull':
        return levels.gullGain;
      case 'thunder':
        return levels.thunderGain;
      case 'fish-splash':
        return levels.fishSplashGain;
      case 'bell':
        return levels.bellGain;
      case 'dog':
        return levels.dogGain;
    }
  };

  const shotPan = (kind: OneShotKind): number =>
    kind === 'bell' || kind === 'dog'
      ? levels.townPan
      : kind === 'creak-heavy' || kind === 'creak'
        ? levels.creakPan
        : 0;

  /** Fetches the first recordings that the weather or the coast now calls for, one kind at a time. */
  const loadWanted = (): void => {
    if (!ctx || pending > 0 || waiting.length === 0 || options.assetBaseUrl === undefined) return;
    const kind = waiting.find(({ kind }) => {
      if (kind === 'rain') return levels.rain > 0;
      if (kind === 'insects') return levels.insects > 0;
      return kind === 'bell' ? levels.bellRate > 0 : levels.dogRate > 0;
    })?.kind;
    if (!kind) return;
    const batch = waiting.filter((s) => s.kind === kind);
    waiting = waiting.filter((s) => s.kind !== kind);
    load(ctx, options.assetBaseUrl, batch);
  };

  /** Poisson events per tick: adapts immediately when rates change; a minimum gap per kind. */
  const tick = (): void => {
    if (!ctx || ctx.state !== 'running' || muted || !haveLevels) return;
    const now = ctx.currentTime;
    loadWanted();
    for (const kind of ONE_SHOT_KINDS) {
      const rate = shotRate(kind);
      if (rate <= 0 || now < nextAllowed[kind]) continue;
      if (Math.random() >= 1 - Math.exp(-rate * TICK_SEC)) continue;
      if (shots[kind].length === 0) {
        if (kind === 'creak' && now >= synthCreakNext) {
          synthCreak();
          synthCreakNext = now + 0.4;
        }
      } else if (kind === 'gull') {
        const before = nextAllowed.gull;
        playShot(kind, levels.gullGain, levels.gullPan, levels.gullPanSpread);
        if (nextAllowed.gull !== before) gullCalls++;
      } else playShot(kind, shotGain(kind), shotPan(kind));
    }
  };

  /** Moves every layer to the current levels; recorded layers take over from synth ones. */
  const applyLevels = (): void => {
    const l: LayerLevels = levels;
    const slow = WEATHER_GLIDE_SEC;
    glide(loopGain.market?.gain, loopReady.market ? l.market * LOOP_TRIM.market : 0);
    glide(marketFilter?.frequency, l.marketBrightHz);
    glide(loopGain.rain?.gain, loopReady.rain ? l.rain * LOOP_TRIM.rain : 0, slow);
    glide(loopGain.insects?.gain, loopReady.insects ? l.insects * LOOP_TRIM.insects : 0, slow);
    // Sea: calm + rough recordings, or whichever loaded, or the synth sea.
    const calm = loopReady['sea-calm'];
    const rough = loopReady['sea-rough'];
    glide(loopGain['sea-calm']?.gain, calm ? (rough ? l.seaCalm : l.sea) * LOOP_TRIM['sea-calm'] : 0, slow);
    glide(loopGain['sea-rough']?.gain, rough ? (calm ? l.seaRough : l.sea) * LOOP_TRIM['sea-rough'] : 0, slow);
    glide(synth.sea?.gain, calm || rough ? 0 : l.sea);
    // Wind: light + strong recordings, brighter with more wind.
    const light = loopReady['wind-light'];
    const strong = loopReady['wind-strong'];
    glide(loopGain['wind-light']?.gain, light ? (strong ? l.windLight : l.wind) * LOOP_TRIM['wind-light'] : 0);
    glide(loopGain['wind-strong']?.gain, strong ? (light ? l.windStrong : l.wind) * LOOP_TRIM['wind-strong'] : 0);
    glide(recordedWindFilter?.frequency, l.windBrightHz);
    glide(synth.wind?.gain, light || strong ? 0 : l.wind);
    glide(windFilter?.frequency, l.windPitchHz);
    // Bow wash and surf.
    glide(loopGain['bow-wash']?.gain, loopReady['bow-wash'] ? l.bowWash * LOOP_TRIM['bow-wash'] : 0);
    glide(synth.bowWash?.gain, loopReady['bow-wash'] ? 0 : l.bowWash);
    glide(loopGain.surf?.gain, loopReady.surf ? l.surf * LOOP_TRIM.surf : 0);
    glide(synth.surf?.gain, loopReady.surf ? 0 : l.surf);
    // Tuna boil: the recorded churn, or a hiss of broken water until it has decoded.
    glide(loopGain.boil?.gain, loopReady.boil ? l.boil * LOOP_TRIM.boil : 0);
    glide(synth.boil?.gain, loopReady.boil ? 0 : 0.5 * l.boil);
    // Canvas: recorded flaps replace the synth flutter.
    glide(synth.canvas?.gain, shots.canvas.length > 0 ? 0 : l.canvas);
  };

  const startLoop = (kind: LoopKind, buffer: AudioBuffer): void => {
    const c = ctx;
    const target = loopGain[kind];
    if (!c || !target) return;
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const { startSec, endSec } = loopBounds(buffer.getChannelData(0), buffer.sampleRate);
    src.loopStart = startSec;
    src.loopEnd = endSec;
    src.connect(target);
    src.start(0, startSec + Math.random() * (endSec - startSec));
    sources.push(src);
    loopReady[kind] = true;
  };

  const load = (c: AudioContext, base: string, batch: readonly SoundFile[]): void => {
    pending += batch.length;
    const settle = (): void => {
      if (ctx !== c) return;
      pending--;
      flushFire();
      flushCall();
    };
    for (const s of batch) {
      const request = primed.get(s.file);
      primed.delete(s.file);
      void (request ? request.then((bytes) => bytes ?? recording(base, s.file)) : recording(base, s.file))
        .then((bytes) => c.decodeAudioData(bytes))
        .then((buffer) => {
          if (ctx !== c) return; // disposed meanwhile
          clips.set(s.file, buffer);
          if (s.kind === 'combat-music') music = buffer;
          else if (
            s.kind === 'oar-stroke' ||
            s.kind === 'anchor-run' ||
            s.kind === 'anchor-splash' ||
            s.kind === 'windlass'
          )
            tackleBuffers.set(s.kind, buffer);
          else if ((LOOP_KINDS as readonly string[]).includes(s.kind)) startLoop(s.kind as LoopKind, buffer);
          else if ((ONE_SHOT_KINDS as readonly string[]).includes(s.kind)) shots[s.kind as OneShotKind].push(buffer);
          if (s.kind === 'anchor-splash') tackleBuffers.set('net-splash', buffer);
          if (s.file === 'creak-2.mp3') tackleBuffers.set('net-haul', buffer);
          loaded++;
          if (haveLevels) applyLevels();
        })
        .catch((e: unknown) => {
          if (ctx !== c) return;
          failed++;
          console.warn(`sea audio: ${s.file} unavailable`, e);
        })
        .finally(settle);
    }
  };

  const build = (): void => {
    const c = new AudioContext();
    ctx = c;
    c.onstatechange = () => {
      if (ctx !== c) return;
      options.onRunningChange?.(c.state === 'running');
      flushFire();
      flushCall();
    };
    options.onRunningChange?.(c.state === 'running');
    master = c.createGain();
    master.gain.value = muted ? 0 : volume;
    const comp = c.createDynamicsCompressor();
    master.connect(comp).connect(c.destination);
    for (const bus of ['ambient', 'effects'] as const) {
      const g = c.createGain();
      g.gain.value = busVolume[bus];
      g.connect(master);
      buses[bus] = g;
    }
    const ambient = buses.ambient!;
    const effects = buses.effects!;

    for (const key of Object.keys(synth) as SynthLayer[]) {
      const g = c.createGain();
      g.gain.value = 0;
      g.connect(ambient);
      synth[key] = g;
    }
    const pink = noiseBuffer(c, 'pink');
    const brown = noiseBuffer(c, 'brown');
    const white = noiseBuffer(c, 'white');
    air = white;

    windFilter = c.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.Q.value = 0.8;
    loop(pink, windFilter, synth.wind!);
    lfo(windFilter.frequency, 0.13, 120);

    const seaFilter = c.createBiquadFilter();
    seaFilter.type = 'lowpass';
    seaFilter.frequency.value = 520;
    const swell = c.createGain();
    swell.gain.value = 0.75;
    loop(brown, seaFilter, swell, synth.sea!);
    lfo(swell.gain, 0.11, 0.25);

    const washFilter = c.createBiquadFilter();
    washFilter.type = 'highpass';
    washFilter.frequency.value = 900;
    loop(white, washFilter, synth.bowWash!);

    const surfFilter = c.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 1400;
    const surfSwell = c.createGain();
    surfSwell.gain.value = 0.6;
    loop(pink, surfFilter, surfSwell, synth.surf!);
    lfo(surfSwell.gain, 0.09, 0.4);

    const canvasFilter = c.createBiquadFilter();
    canvasFilter.type = 'bandpass';
    canvasFilter.frequency.value = 240;
    canvasFilter.Q.value = 2.5;
    const flutter = c.createGain();
    flutter.gain.value = 0.7;
    loop(white, canvasFilter, flutter, synth.canvas!);
    lfo(flutter.gain, 3.1, 0.3);

    const boilFilter = c.createBiquadFilter();
    boilFilter.type = 'bandpass';
    boilFilter.frequency.value = 2400;
    boilFilter.Q.value = 0.6;
    const thrash = c.createGain();
    thrash.gain.value = 0.6;
    loop(white, boilFilter, thrash, synth.boil!);
    lfo(thrash.gain, 6.3, 0.35);

    // Recorded loop voices (silent until their buffer decodes).
    recordedWindFilter = c.createBiquadFilter();
    recordedWindFilter.type = 'lowpass';
    recordedWindFilter.frequency.value = 3000;
    recordedWindFilter.connect(ambient);
    marketFilter = c.createBiquadFilter();
    marketFilter.type = 'lowpass';
    marketFilter.frequency.value = 3000;
    marketFilter.connect(ambient);
    for (const kind of LOOP_KINDS) {
      const g = c.createGain();
      g.gain.value = 0;
      g.connect(
        kind === 'wind-light' || kind === 'wind-strong'
          ? recordedWindFilter
          : kind === 'market'
            ? marketFilter
            : ambient,
      );
      loopGain[kind] = g;
    }
    // One-shot voice pool.
    for (const kind of ONE_SHOT_KINDS) {
      for (let i = 0; i < ONE_SHOT[kind].voices; i++) {
        const gain = c.createGain();
        const pan = c.createStereoPanner();
        gain.connect(pan).connect(effects);
        voices[kind].push({ gain, pan, busyUntil: 0 });
      }
    }

    ticker = setInterval(tick, TICK_SEC * 1000);
    if (options.assetBaseUrl === undefined) return;
    // The sound lab, which leaves `kraken` unset, loads every credited recording.
    const late = (s: SoundFile) => options.kraken !== undefined && LATE_KINDS.includes(s.kind);
    waiting = sounds.filter(late);
    load(
      c,
      options.assetBaseUrl,
      sounds.filter((s) => !late(s)),
    );
  };

  function setTackleSound(kind: TackleSound, elapsed: number | null): void {
    const buffer = tackleBuffers.get(kind);
    if (!ctx || !buffer || !buses.effects) return;
    const voice = tackleVoices.get(kind);
    const loop = kind === 'windlass';
    const audible = elapsed !== null && elapsed >= 0 && (loop || elapsed < buffer.duration);
    if (voice) {
      if (audible && Math.abs(ctx.currentTime - voice.started - elapsed) < 0.3) return;
      voice.source.stop();
      voice.source.disconnect();
      tackleVoices.delete(kind);
    }
    if (!audible) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    src.connect(buses.effects);
    src.start(0, elapsed % buffer.duration);
    tackleVoices.set(kind, { source: src, started: ctx.currentTime - elapsed });
  }

  return {
    get started() {
      return ctx !== null;
    },
    start() {
      if (disposed) return;
      if (!ctx) build();
      if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') {
        // A denied gesture leaves the speaker available for a retry.
        void ctx.resume().catch(() => {});
      }
    },
    rest(resting) {
      if (!ctx || ctx.state === 'closed') return;
      void (resting ? ctx.suspend() : ctx.resume()).catch(() => {});
    },
    primeKraken() {
      if (disposed || sounds === manifest || options.assetBaseUrl === undefined) return;
      const extra = manifest.filter(creature);
      sounds = manifest;
      if (ctx) load(ctx, options.assetBaseUrl, extra);
      else for (const sound of extra) prime(sound.file);
    },
    update(conditions) {
      if (!ctx) return;
      writeLayerLevels(conditions, levels);
      haveLevels = true;
      applyLevels();
    },
    setAnchorSound: setTackleSound,
    setOarSound: (elapsed) => setTackleSound('oar-stroke', elapsed),
    setNetSound: setTackleSound,
    setCombat(active) {
      if (!ctx || !music || !buses.ambient || active === !!score) return;
      const now = ctx.currentTime;
      if (score) {
        score.gain.gain.setTargetAtTime(0, now, 0.32);
        score.source.stop(now + 1.8);
        score = undefined;
        return;
      }
      const source = ctx.createBufferSource();
      source.buffer = music;
      source.loop = true;
      const bounds = loopBounds(music.getChannelData(0), music.sampleRate);
      source.loopStart = bounds.startSec;
      source.loopEnd = bounds.endSec;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.82, now, 0.2);
      source.connect(gain).connect(buses.ambient);
      source.onended = () => gain.disconnect();
      source.start(now, source.loopStart);
      score = { source, gain };
    },
    impact(kind, pace = 1, strength = 1) {
      if (!ctx || muted) return;
      if (kind.startsWith('kraken-') && (pending > 0 || ctx.state !== 'running')) {
        call = { kind, pace, strength, at: performance.now(), played: new Set() };
        flushCall();
        return;
      }
      if (kind === 'fire' && pending > 0 && (!clips.has('thunder-4.mp3') || !clips.has('canvas-5.mp3'))) {
        fireUntil = performance.now() + 450;
        return;
      }
      fireUntil = 0;
      if (ctx.state === 'running' && buses.effects) playImpact(ctx, buses.effects, clips, kind, pace, strength);
    },
    handle(kind, strength) {
      if (!ctx || muted) return;
      playShot(kind, HANDLING_GAIN[kind] * clamp(strength, 0, 1));
    },
    fishSplash(slash) {
      if (!ctx || ctx.state !== 'running' || muted || !haveLevels) return;
      const gain = levels.fishSplashGain * (slash ? 0.7 : 1);
      if (gain < 0.02 || ctx.currentTime < nextAllowed['fish-splash'] || shots['fish-splash'].length === 0) return;
      const before = nextAllowed['fish-splash'];
      playShot('fish-splash', gain);
      if (nextAllowed['fish-splash'] !== before) splashes++;
    },
    thunder(distanceM, bearing) {
      const c = ctx;
      const list = shots.thunder;
      if (!c || c.state !== 'running' || !buses.effects || list.length === 0) return;
      const { delaySec, gain, cutoffHz } = clapOf(distanceM);
      const src = c.createBufferSource();
      const air = c.createBiquadFilter();
      const level = c.createGain();
      const pan = c.createStereoPanner();
      lastPick.thunder = (lastPick.thunder + 1) % list.length;
      src.buffer = list[lastPick.thunder]!;
      air.type = 'lowpass';
      air.frequency.value = cutoffHz;
      level.gain.value = gain * ONE_SHOT.thunder.trim;
      pan.pan.value = clamp(bearing, -1, 1) * 0.7;
      src.connect(air).connect(level).connect(pan).connect(buses.effects);
      src.onended = () => pan.disconnect();
      src.start(c.currentTime + delaySec);
    },
    breath(kind, distanceM, bearing) {
      const c = ctx;
      const gain = breathGain(kind, distanceM);
      if (!c || c.state !== 'running' || muted || !air || !buses.effects || gain < 0.005) return;
      const now = c.currentTime;
      const whale = kind === 'whale';
      // Air driven hard through a blowhole, then the hollow gasp in. A whale's is long and low.
      const [out, gap, gasp] = whale ? [1.7, 0.25, 0.9] : [0.22, 0.05, 0.16];
      const src = c.createBufferSource();
      const throat = c.createBiquadFilter();
      const level = c.createGain();
      const pan = c.createStereoPanner();
      src.buffer = air;
      throat.type = 'bandpass';
      throat.Q.value = whale ? 0.6 : 0.9;
      throat.frequency.setValueAtTime(whale ? 950 : 2600, now);
      throat.frequency.exponentialRampToValueAtTime(whale ? 420 : 1500, now + out);
      throat.frequency.linearRampToValueAtTime(whale ? 760 : 2100, now + out + gap + gasp);
      const top = gain * 2.2;
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(top, now + (whale ? 0.09 : 0.018));
      level.gain.exponentialRampToValueAtTime(top * 0.02, now + out);
      level.gain.setValueAtTime(top * 0.02, now + out + gap);
      level.gain.linearRampToValueAtTime(top * 0.22, now + out + gap + 0.5 * gasp);
      level.gain.linearRampToValueAtTime(0, now + out + gap + gasp);
      pan.pan.value = clamp(bearing, -1, 1) * 0.8;
      src.connect(throat).connect(level).connect(pan).connect(buses.effects);
      src.onended = () => pan.disconnect();
      const length = out + gap + gasp;
      src.start(now, Math.random() * (air.duration - length - 0.1), length + 0.05);
      breaths++;
    },
    inspect() {
      const running = ctx?.state === 'running';
      const voice = !ctx ? 'off' : loopReady.boil ? 'recorded' : 'synth';
      const level = haveLevels ? levels.boil : 0;
      return {
        running,
        marketLevel: loopReady.market ? levels.market : 0,
        combatMusic: !!score,
        muted,
        boil: {
          level,
          voice,
          audible: running && !muted && volume > 0 && busVolume.ambient > 0 && level > 0,
          splashes,
          splashRecordings: shots['fish-splash'].length,
        },
        layers: haveLevels ? { ...levels } : null,
        breaths,
        gullRate: haveLevels ? levels.gullRate : 0,
        gullCalls,
        gullRecordings: shots.gull.length,
      };
    },
    setVolume(v) {
      volume = clamp(v, 0, 1);
      glide(master?.gain, muted ? 0 : volume);
    },
    setMuted(m) {
      if (m) {
        fireUntil = 0;
        call = undefined;
      }
      muted = m;
      glide(master?.gain, muted ? 0 : volume);
    },
    setBusVolume(bus, v) {
      busVolume[bus] = clamp(v, 0, 1);
      glide(buses[bus]?.gain, busVolume[bus]);
    },
    status() {
      const total = options.assetBaseUrl === undefined ? 0 : sounds.length - waiting.length;
      const recordings: SeaAudioStatus['recordings'] =
        !ctx || total === 0
          ? 'off'
          : pending > 0
            ? 'loading'
            : failed === 0
              ? 'ready'
              : loaded === 0
                ? 'failed'
                : 'partial';
      return { recordings, loaded, failed, total };
    },
    dispose() {
      disposed = true;
      pending = 0;
      fireUntil = 0;
      call = undefined;
      primed.clear();
      if (ticker) clearInterval(ticker);
      ticker = null;
      for (const s of sources) s.stop();
      sources.length = 0;
      for (const { source } of tackleVoices.values()) source.stop();
      tackleVoices.clear();
      score?.source.stop();
      score = music = undefined;
      if (ctx) {
        ctx.onstatechange = null;
        void ctx.close();
      }
      ctx = null;
    },
  };
}
