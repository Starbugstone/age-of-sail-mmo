import type { InjectionKey } from 'vue';
import type { SoundSettings } from '@aos/game-api';

/**
 * Two short trade cues, synthesised in Web Audio (no recording ships for them): a coin chink for
 * a sale and a dull crate thud for a purchase. Played only on a confirmed fill, at the player's
 * master × effects volume, never when muted. The game provides its sound settings under
 * `tradeSoundKey`; without them (the lab, a test) the market stays silent.
 */
export type TradeCue = 'coin' | 'crate';
export const tradeSoundKey: InjectionKey<() => SoundSettings> = Symbol('trade-sound');

/** Linear gain for a cue, or 0 when it must not sound. Tuning default: set by ear. */
export function cueGain(settings: SoundSettings | undefined) {
  if (!settings || settings.muted) return 0;
  return 0.5 * (settings.volume / 100) * (settings.effects / 100);
}

let ctx: AudioContext | undefined;
/** Create or resume the context inside the click that places the order (autoplay policy). */
export function primeTradeSound(settings: SoundSettings | undefined) {
  if (cueGain(settings) === 0 || typeof AudioContext === 'undefined') return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = undefined;
  }
}

export function playTradeCue(cue: TradeCue, settings: SoundSettings | undefined) {
  const gain = cueGain(settings);
  if (!ctx || gain === 0 || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.value = gain;
  out.connect(ctx.destination);
  if (cue === 'coin') {
    // Two struck coins: bright partials with a fast decay, the second a little later and higher.
    for (const [delay, base] of [
      [0, 2637],
      [0.07, 3136],
    ] as const) {
      for (const [ratio, level] of [
        [1, 0.32],
        [2.76, 0.12],
        [5.4, 0.05],
      ] as const) {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = base * ratio;
        env.gain.setValueAtTime(0, t + delay);
        env.gain.linearRampToValueAtTime(level, t + delay + 0.004);
        env.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.28);
        osc.connect(env).connect(out);
        osc.start(t + delay);
        osc.stop(t + delay + 0.3);
      }
    }
  } else {
    // A crate set down on planks: a low sine thump under a short burst of filtered noise.
    const thump = ctx.createOscillator();
    const body = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(140, t);
    thump.frequency.exponentialRampToValueAtTime(55, t + 0.12);
    body.gain.setValueAtTime(0.9, t);
    body.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    thump.connect(body).connect(out);
    thump.start(t);
    thump.stop(t + 0.25);
    const length = Math.floor(ctx.sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
    const noise = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const knock = ctx.createGain();
    noise.buffer = buffer;
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    knock.gain.value = 0.5;
    noise.connect(filter).connect(knock).connect(out);
    noise.start(t);
  }
  window.setTimeout(() => out.disconnect(), 600);
}
