import type { SailPlan } from '@aos/contracts';
import type { GustMode } from './testParams';

export interface WindCues {
  gale: boolean;
  galeMode: GustMode;
  irons: boolean;
  luffing: boolean;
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
    gale: holdGale ? speed >= 11.5 : speed > 12.5,
    galeMode: wind.mode,
    luffing: !irons && sails !== 'furled' && angle < edge + 0.18 && fill < (previous.luffing ? 0.28 : 0.16),
  };
}
