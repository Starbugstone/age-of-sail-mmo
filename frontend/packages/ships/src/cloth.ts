import { angleDelta, clamp, TAU, wrapAngle, type RigState } from '@aos/contracts';

/** Stable across reloads, LODs and fleet loading order, including sister ships with adjacent IDs. */
export function vesselPhase(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  return ((hash >>> 0) / 2 ** 32) * TAU;
}

interface ClothTrim {
  timeSec: number;
  windRad: number;
  airSpeed: number;
  /** The observed apparent wind (`RigState.flagWind`) for the flag and smoke. */
  flagWindRad: number;
  flagAirSpeed: number;
  gather: number;
  fill: number;
  sailPhase: number;
  flagPhase: number;
}

/** One trim history per hull, shared by every LOD. A paused or stepped lab uses the simulation clock. */
export function trimCloth(previous: ClothTrim | undefined, rig: RigState, timeSec: number, phase: number): ClothTrim {
  const prior = previous && previous.timeSec <= timeSec ? previous : undefined;
  const dt = prior ? timeSec - prior.timeSec : 0;
  const wind = rig.apparentWindRelRad;
  const gatherTarget = rig.sails === 'furled' ? 1 : rig.sails === 'reefed' ? 0.5 : 0;
  const gather = prior ? prior.gather + (gatherTarget - prior.gather) * -Math.expm1(-dt / 0.85) : gatherTarget;
  const response = -Math.expm1(-dt / 0.35);
  const windRad = prior ? wrapAngle(prior.windRad + angleDelta(prior.windRad, wind) * response) : wrapAngle(wind);
  const speed = clamp(rig.apparentWindSpeedMs, 0, 40);
  const airSpeed = prior ? prior.airSpeed + (speed - prior.airSpeed) * response : speed;
  const breeze = clamp(airSpeed / 18, 0, 1);
  const flag = rig.flagWind ?? { relRad: wind, speedMs: rig.apparentWindSpeedMs };
  const flagWindRad = prior
    ? wrapAngle(prior.flagWindRad + angleDelta(prior.flagWindRad, flag.relRad) * response)
    : wrapAngle(flag.relRad);
  const flagSpeed = clamp(flag.speedMs, 0, 40);
  const flagAirSpeed = prior ? prior.flagAirSpeed + (flagSpeed - prior.flagAirSpeed) * response : flagSpeed;
  const flagBreeze = clamp(flagAirSpeed / 18, 0, 1);
  // Integrate rates: multiplying session time by a changing wind speed would jump the phase.
  const elapsed = prior ? dt : timeSec;
  return {
    timeSec,
    windRad,
    airSpeed,
    flagWindRad,
    flagAirSpeed,
    gather,
    fill: prior ? prior.fill + (rig.sailFill - prior.fill) * -Math.expm1(-dt / 0.42) : rig.sailFill,
    sailPhase: wrapAngle((prior?.sailPhase ?? phase) + elapsed * (2.1 + 6.7 * breeze)),
    flagPhase: wrapAngle((prior?.flagPhase ?? phase) + elapsed * (1.3 + 11 * flagBreeze)),
  };
}

export function clothWeights(trim: ClothTrim, reducedMotion: boolean, phase: number) {
  const { gather, windRad, airSpeed, flagAirSpeed, sailPhase, flagPhase, timeSec } = trim;
  const stream = clamp(flagAirSpeed / 7, 0, 1);
  const flagGale = clamp((flagAirSpeed - 5) / 13, 0, 1);
  const gale = clamp((airSpeed - 5) / 13, 0, 1);
  // Quadratic in light air, so canvas hangs nearly flat at 2 kn, and full camber by a fresh breeze:
  // 12 kn of true wind on a reach (about 6 m/s apparent) carries roughly three quarters of it.
  const pressure = clamp(1.02 * -Math.expm1(-((airSpeed / 5) ** 2)), 0, 1);
  // The simulator's reefed fill tops out at 0.6. A sheet that is drawing under reef still has a taut foot.
  const drawing = clamp(trim.fill / (1 - 0.8 * gather), 0, 1) * clamp((1 - Math.cos(windRad)) / 0.16, 0, 1);
  const exposed = 1 - gather;
  const gust = Math.sin(timeSec * 1.73 + phase) * Math.sin(timeSec * 0.83 - phase);
  const belly = exposed * pressure * drawing * (reducedMotion ? 1 : 0.96 + 0.04 * gust);
  const slack = 1 - drawing;
  const folds = reducedMotion ? 0 : exposed * stream * (0.25 * drawing + slack * (0.66 + 0.34 * gale));
  const flogPhase = sailPhase + slack * (0.3 + 1.1 * gale) * Math.sin(timeSec * 3.7 + phase);
  // A light breeze lifts the fly first. Under tension, the creases travel faster with less excursion.
  const flagRipple = reducedMotion ? 0 : clamp(flagAirSpeed / 3, 0, 1) * (0.95 - 0.55 * flagGale);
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
