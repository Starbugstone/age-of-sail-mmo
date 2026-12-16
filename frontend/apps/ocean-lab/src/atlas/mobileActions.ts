import { dockingAdvice } from './harbour';
import type { Reading } from './sailing';

export type MobileActionKind = 'dock' | 'fish' | 'recover';

export interface MobileAction {
  kind: MobileActionKind;
  label: string;
  disabled: boolean;
}

/**
 * Contextual sea actions surfaced outside the mobile sailing menu whenever the captain can act
 * right now (docking, casting/hauling nets or trailing lines, or rowing clear of shore), plus
 * active in-progress states (mooring or nets soaking/trailing) so feedback stays on screen.
 */
export function mobileActions(ship: Reading, state: { docked: boolean; docking: boolean }): MobileAction[] {
  if (state.docked) return [];
  const actions: MobileAction[] = [];
  const town = ship.nearby.town;
  if (town && !dockingAdvice(ship)) {
    actions.push({
      kind: 'dock',
      label: state.docking ? 'Mooring…' : 'Dock at ' + town.name,
      disabled: state.docking,
    });
  }
  if (!ship.weighing && (ship.canFish || ship.netsOut)) {
    actions.push({
      kind: 'fish',
      label: ship.netLabel,
      disabled: !ship.canFish,
    });
  }
  if (ship.canRecover) {
    actions.push({
      kind: 'recover',
      label: 'Row clear of shore',
      disabled: state.docking,
    });
  }
  return actions;
}
