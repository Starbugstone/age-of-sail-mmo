import { STOWED_SWEEPS, type ShipRowing } from '@aos/contracts';
import voyage from '@shared/data/sailing/voyage.json';

/** Level orders can reverse at any tick, including while the clock is paused. */
export function advanceSweeps(state = STOWED_SWEEPS, out: boolean, dt = 0): ShipRowing {
  const change = out ? dt / voyage.runOutSec : -dt / voyage.shipSweepsSec;
  const deployment = state.deployment + change;
  if (out && deployment >= 1 - 1e-9) return { phase: 'rowing', deployment: 1 };
  if (!out && deployment <= 1e-9) return STOWED_SWEEPS;
  return { phase: out ? 'running-out' : 'shipping', deployment };
}
