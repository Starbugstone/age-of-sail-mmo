import { angleDelta, clamp, TAU, wrapAngle, type RigState } from '@aos/contracts';

/** Stable across reloads, LODs and fleet loading order, including sister ships with adjacent IDs. */
export function vesselPhase(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  return ((hash >>> 0) / 2 ** 32) * TAU;
}

/** A damped spring, solved exactly: any split of the same time gives the same motion. */
export function spring(offset: number, rate: number, dt: number, stiffness: number, damping: number) {
  const decay = Math.exp(-damping * stiffness * dt);
  const sway = stiffness * Math.sqrt(1 - damping * damping);
  const push = (rate + damping * stiffness * offset) / sway;
  const cos = Math.cos(sway * dt),
    sin = Math.sin(sway * dt);
  return {
    offset: decay * (offset * cos + push * sin),
    rate: decay * (rate * cos - (damping * stiffness * push + sway * offset) * sin),
  };
}

const braceRad = (wind: number) => Math.atan2(-0.76 * Math.sin(wind), 0.87 - 0.5 * Math.cos(wind));

interface ClothTrim {
  timeSec: number;
  windRad: number;
  airSpeed: number;
  reef: number;
  gather: number;
  gatherRate: number;
  fill: number;
  fillRate: number;
  /** The watch hauls round one mast after another. */
  foreBrace: number;
  mainBrace: number;
  sheet: number;
  sailPhase: number;
  flagPhase: number;
}

/** One trim history per hull, shared by every LOD. A paused or stepped lab uses the simulation clock. */
export function trimCloth(previous: ClothTrim | undefined, rig: RigState, timeSec: number, phase: number): ClothTrim {
  const prior = previous && previous.timeSec <= timeSec ? previous : undefined;
  const dt = prior ? timeSec - prior.timeSec : 0;
  const wind = rig.apparentWindRelRad;
  const gatherTarget = rig.sails === 'furled' ? 1 : rig.sails === 'reefed' ? 0.5 : 0;
  // Canvas has weight: it gathers slowly at first, and snaps a little past full as it takes the wind.
  const hauled = spring(prior ? prior.gather - gatherTarget : 0, prior?.gatherRate ?? 0, dt, 1.7, 0.97);
  const drawn = spring(prior ? prior.fill - rig.sailFill : 0, prior?.fillRate ?? 0, dt, 3.4, 0.52);
  const response = -Math.expm1(-dt / 0.35);
  const windRad = prior ? wrapAngle(prior.windRad + angleDelta(prior.windRad, wind) * response) : wrapAngle(wind);
  const speed = clamp(rig.apparentWindSpeedMs, 0, 40);
  const airSpeed = prior ? prior.airSpeed + (speed - prior.airSpeed) * response : speed;
  const breeze = clamp(airSpeed / 18, 0, 1);
  const reef = Number(rig.sails === 'reefed');
  // Integrate rates: multiplying session time by a changing wind speed would jump the phase.
  const elapsed = prior ? dt : timeSec;
  const haul = (from: number | undefined, to: number, seconds: number) =>
    from === undefined ? to : from + (to - from) * -Math.expm1(-dt / seconds);
  return {
    timeSec,
    windRad,
    airSpeed,
    reef: haul(prior?.reef, reef, 1.3),
    gather: clamp(gatherTarget + hauled.offset, 0, 1),
    gatherRate: hauled.rate,
    fill: rig.sailFill + drawn.offset,
    fillRate: drawn.rate,
    foreBrace: haul(prior?.foreBrace, braceRad(windRad), 0.7),
    mainBrace: haul(prior?.mainBrace, braceRad(windRad), 1.3),
    sheet: haul(prior?.sheet, 0.73 * Math.sin(windRad), 0.6),
    sailPhase: wrapAngle((prior?.sailPhase ?? phase) + elapsed * (2.1 + 6.7 * breeze)),
    flagPhase: wrapAngle((prior?.flagPhase ?? phase) + elapsed * (1.3 + 11 * breeze)),
  };
}

/** Light upper canvas comes in before the courses and is set after them. */
export function upperReef({ reef, gather }: Pick<ClothTrim, 'reef' | 'gather'>) {
  return reef + (1 - reef) * Math.min(1, 2.6 * gather) * (1 - gather);
}

/** Bend of the masts at the truck, in metres to starboard and ahead, and how hard the loose lines swing. */
export class MastWhip {
  starboard = 0;
  ahead = 0;
  swing = 0;
  private starboardRate = 0;
  private aheadRate = 0;
  private timeSec = -1;
  private roll = 0;
  private pitch = 0;

  update(trim: ClothTrim, rollRad: number, pitchRad: number, still: boolean, phase: number) {
    const dt = trim.timeSec - this.timeSec;
    this.timeSec = trim.timeSec;
    if (still || dt < 0 || dt > 0.5) {
      this.starboard = this.ahead = this.starboardRate = this.aheadRate = this.swing = 0;
      this.roll = rollRad;
      this.pitch = pitchRad;
      return;
    }
    if (!dt) return;
    const load = clamp(trim.airSpeed / 16, 0, 1.3) ** 2 * (0.35 + 0.65 * (1 - trim.gather));
    const gust = 1 + 0.55 * Math.sin(trim.timeSec * 1.73 + phase) * Math.sin(trim.timeSec * 0.83 - phase);
    // Heavy topmasts trail behind the hull as she rolls and pitches under them.
    const starboard =
      -0.17 * load * gust * Math.sin(trim.windRad) - 1.5 * clamp((rollRad - this.roll) / dt, -0.12, 0.12);
    const ahead = -0.12 * load * gust * Math.cos(trim.windRad) - 1.5 * clamp((pitchRad - this.pitch) / dt, -0.08, 0.08);
    this.roll = rollRad;
    this.pitch = pitchRad;
    const x = spring(this.starboard - starboard, this.starboardRate, dt, 5.2, 0.24);
    const z = spring(this.ahead - ahead, this.aheadRate, dt, 5.9, 0.24);
    this.starboard = starboard + x.offset;
    this.starboardRate = x.rate;
    this.ahead = ahead + z.offset;
    this.aheadRate = z.rate;
    this.swing = 0.05 + 0.13 * clamp(trim.airSpeed / 16, 0, 1) + 0.2 * Math.min(0.6, Math.hypot(x.rate, z.rate));
  }
}

export function clothWeights(trim: ClothTrim, reducedMotion: boolean, phase: number) {
  const { gather, windRad, airSpeed, sailPhase, flagPhase, timeSec } = trim;
  const stream = clamp(airSpeed / 10.5, 0, 1);
  const gale = clamp((airSpeed - 5) / 13, 0, 1);
  // The sailing assist already gives the rig 4 m/s in a lull. Leave
  // room for the canvas to fill and the flag to lift through a fresh breeze.
  const pressure = clamp(1.02 * -Math.expm1(-((airSpeed / 7.8) ** 2)), 0, 1);
  // The simulator's reefed fill tops out at 0.6. A sheet that is drawing under reef still has a taut foot.
  const drawing = clamp(trim.fill / (1 - 0.8 * gather), 0, 1.12) * clamp((1 - Math.cos(windRad)) / 0.16, 0, 1);
  const exposed = 1 - gather;
  const gust = Math.sin(timeSec * 1.73 + phase) * Math.sin(timeSec * 0.83 - phase);
  const belly = exposed * pressure * drawing * (reducedMotion ? 1 : 0.96 + 0.04 * gust);
  const slack = Math.max(0, 1 - drawing);
  const folds = reducedMotion ? 0 : exposed * stream * (0.25 * drawing + slack * (0.66 + 0.34 * gale));
  const flogPhase = sailPhase + slack * (0.3 + 1.1 * gale) * Math.sin(timeSec * 3.7 + phase);
  // A light breeze lifts the fly first. Under tension, the creases travel faster with less excursion.
  const flagRipple = reducedMotion ? 0 : clamp(airSpeed / 3, 0, 1) * (0.95 - 0.55 * gale);
  return {
    Gather: gather,
    Pressure: belly,
    Backwind: belly * (0.5 + 0.5 * clamp(5 * Math.sin(windRad), -1, 1)),
    LuffSin: folds * Math.sin(flogPhase),
    LuffCos: folds * Math.cos(flogPhase),
    FlagDroop: 1 - stream * stream * (3 - 2 * stream),
    FlagWave: flagRipple * Math.sin(flagPhase),
    FlagReturn: flagRipple * Math.cos(flagPhase),
  };
}
