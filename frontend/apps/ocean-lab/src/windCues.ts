import type { SailPlan } from '@aos/contracts';

interface WindCues {
  gale: boolean;
  irons: boolean;
  luffing: boolean;
}

/** Schmitt thresholds on each observation, independent of render rate and camera position. */
export function windCues(
  previous: WindCues,
  speed: number,
  angle: number,
  edge: number,
  fill: number,
  sails: SailPlan,
): WindCues {
  const irons = angle <= edge + (previous.irons ? Math.PI / 180 : 0);
  return {
    irons,
    gale: previous.gale ? speed >= 11.5 : speed > 12.5,
    luffing: !irons && sails !== 'furled' && angle < edge + 0.18 && fill < (previous.luffing ? 0.28 : 0.16),
  };
}
