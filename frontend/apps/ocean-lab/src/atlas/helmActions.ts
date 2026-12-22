import { dockingAdvice } from './harbour';
import type { Reading } from './sailing';

export type HelmActionKind = 'dock' | 'fish' | 'recover';

export interface HelmAction {
  kind: HelmActionKind;
  label: string;
  disabled: boolean;
}

/**
 * What the captain can do right now, as the gold buttons above the helm on every screen: docking,
 * casting or hauling, rowing clear of shore. Work under way (mooring, nets soaking) stays there too,
 * so feedback is always in the same place.
 */
export function helmActions(ship: Reading, state: { docked: boolean; docking: boolean }): HelmAction[] {
  if (state.docked) return [];
  const actions: HelmAction[] = [];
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

/**
 * Why the ship cannot dock at the town beside her. Silent under a plotted course, which docks or
 * passes by itself, and while she is sailing away.
 */
export function quayAdvice(ship: Reading) {
  if (ship.target || ship.range >= 1200) return '';
  const { approach } = ship.nearby.town;
  const towards = Math.atan2(approach.x - ship.pos.x, approach.z - ship.pos.z);
  const leaving = ship.speed >= 1 && ship.range > 200 && Math.cos(towards - ship.headingRad) < 0;
  return leaving ? '' : dockingAdvice(ship);
}
