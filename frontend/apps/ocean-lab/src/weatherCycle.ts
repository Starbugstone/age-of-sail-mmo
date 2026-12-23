import {
  angleDelta,
  clamp,
  knotsToMs,
  smooth,
  wrapAngle,
  type EnvironmentState,
  type SeaStateId,
} from '@aos/contracts';
import schedule from '@shared/data/ocean/lab-weather.json';
import defaults from '@shared/data/ocean/weather.json';
import { degToRad } from './testParams';

type Conditions = Pick<EnvironmentState, 'wind' | 'seaState'>;

const forecast = schedule.forecast.map(({ atSec, sea, windFromDeg, windKn }) => ({
  atSec,
  seaState: sea as SeaStateId,
  wind: { fromRad: degToRad(windFromDeg), speedMs: knotsToMs(windKn) },
}));

export const openingWeather = forecast[0]!;

export interface WeatherLeg {
  readonly from: Conditions;
  readonly to: Conditions;
  readonly startSec: number;
  readonly endSec: number;
}

/** Absolute simulation time restores a mid-front voyage without replaying earlier weather.
 * Rejoining from manual controls allows at least a normal blend before the next forecast. */
export function weatherLegAt(timeSec: number, rejoin?: Conditions): WeatherLeg {
  const lookAhead = timeSec + (rejoin ? defaults.transitionSec : 0);
  const epoch = Math.floor(lookAhead / schedule.periodSec) * schedule.periodSec;
  let index = forecast.length - 1;
  while (index > 0 && forecast[index]!.atSec > lookAhead - epoch) index--;
  const from = forecast[index]!;
  const next = forecast[index + 1];
  return {
    from: rejoin ?? from,
    to: next ?? openingWeather,
    startSec: rejoin ? timeSec : epoch + from.atSec,
    endSec: epoch + (next?.atSec ?? schedule.periodSec),
  };
}

/** Match the visual smoothstep on each sailing tick. The nearer preset supplies the discrete
 * passage penalty, wildlife conditions and audio. No wave or render queries drive navigation. */
export function weatherAt(leg: WeatherLeg, timeSec: number): Conditions {
  const { from, to, startSec, endSec } = leg;
  const u = clamp((timeSec - startSec) / (endSec - startSec), 0, 1);
  const blend = smooth(u);
  return {
    seaState: u < 0.5 ? from.seaState : to.seaState,
    wind: {
      fromRad: wrapAngle(from.wind.fromRad + blend * angleDelta(from.wind.fromRad, to.wind.fromRad)),
      speedMs: from.wind.speedMs + blend * (to.wind.speedMs - from.wind.speedMs),
    },
  };
}
