import type { SailPlan } from '@aos/contracts';
import type { GustMode } from './testParams';

export interface WindCues {
  gale: boolean;
  galeMode: GustMode;
  irons: boolean;
  luffing: boolean;
}

export function galeWind(speedMs: number, previous: boolean): boolean {
  return previous ? speedMs >= 11.5 : speedMs > 12.5;
}

/** Schmitt thresholds on each observation, independent of render rate and camera position. */
export function windCues(
  previous: WindCues,
  wind: { mode: GustMode; meanMs: number; effectiveMs: number },
  angle: number,
  edge: number,
  fill: number,
  sails: SailPlan,
): WindCues {
  const irons = angle <= edge + (previous.irons ? Math.PI / 180 : 0);
  const speed = wind.mode === 'gameplay' ? wind.effectiveMs : wind.meanMs;
  const holdGale = previous.gale && previous.galeMode === wind.mode;
  return {
    irons,
    gale: galeWind(speed, holdGale),
    galeMode: wind.mode,
    luffing: !irons && sails !== 'furled' && angle < edge + 0.18 && fill < (previous.luffing ? 0.28 : 0.16),
  };
}
