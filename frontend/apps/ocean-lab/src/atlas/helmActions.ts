import { dockingAdvice } from './harbour';
import { outpostNear } from './outposts';
import type { Reading } from './sailing';
import type { Call } from './story/useStories';
import { canMoor, canNet, type StandingOrder } from './standingOrder';

export type HelmActionKind = 'dock' | 'market' | 'outpost' | 'moor' | 'fish' | 'net' | 'recover' | 'course';

export interface HelmAction {
  kind: HelmActionKind;
  label: string;
  disabled: boolean;
}

/**
 * What the captain can do right now, as the gold buttons above the helm on every screen: docking,
 * casting or hauling, stopping to do either, rowing clear of shore or taking up a dropped course.
 * Work under way (mooring, nets soaking) stays there too, so feedback is always in the same place.
 */
export function helmActions(
  ship: Reading,
  state: { docked: boolean; docking: boolean; order?: StandingOrder; lostCourse?: string },
): HelmAction[] {
  if (state.docked) return [];
  if (state.order && !state.docking)
    return [
      {
        kind: state.order,
        label: state.order === 'moor' ? 'Slowing to dock…' : 'Slowing to fish…',
        disabled: true,
      },
    ];
  const actions: HelmAction[] = [];
  const town = ship.nearby.town;
  if (town && !dockingAdvice(ship)) {
    actions.push({
      kind: 'dock',
      label: state.docking ? 'Mooring…' : 'Dock at ' + town.name,
      disabled: state.docking,
    });
    if (!state.docking) actions.push({ kind: 'market', label: 'Market', disabled: false });
  } else if (canMoor(ship) && !state.docking) {
    actions.push({ kind: 'moor', label: ship.anchored ? 'Weigh and dock' : 'Stop and dock', disabled: false });
  }
  // A fort or light near a town keeps its own button, after the town's.
  const near = outpostNear(ship.pos);
  if (near && !dockingAdvice(ship, near.range)) {
    actions.push({
      kind: 'outpost',
      label: state.docking ? 'Mooring…' : 'Dock at ' + near.outpost.name,
      disabled: state.docking,
    });
  }
  if (!ship.weighing && (ship.canFish || ship.netsOut)) {
    actions.push({
      kind: 'fish',
      label: ship.netLabel,
      disabled: !ship.canFish,
    });
  } else if (canNet(ship) && !state.docking) {
    const lying = ship.speed < 1 && ship.activeGround?.method === 'anchor';
    actions.push({ kind: 'net', label: lying ? 'Anchor and fish' : 'Stop and fish', disabled: false });
  }
  // Also beside a dropped course: near the shore the pilot may find no way back to it.
  if (ship.canRecover) {
    actions.push({
      kind: 'recover',
      label: 'Row clear of shore',
      disabled: state.docking,
    });
  }
  if (state.lostCourse && !state.docking)
    actions.push({ kind: 'course', label: 'Back to course · ' + state.lostCourse, disabled: false });
  return actions;
}

/**
 * The one paper slip above the helm, which is also what E opens. At sea a story comes before a town in
 * need: it is soon out of reach, and the town's slip stays for nine kilometres. What a quay merely says
 * hides nothing there is to do, and a promise still kilometres away hides no town in need.
 */
export function helmSlip(o: {
  crisis: boolean;
  docked: boolean;
  story?: Pick<Call, 'kind' | 'far'> | null;
  work: boolean;
}) {
  const asks = o.story && o.story.kind !== 'greeting';
  if (o.crisis && (o.docked || !asks || o.story?.far)) return 'crisis';
  if (asks) return 'story';
  return o.work ? 'work' : o.story && 'greeting';
}

/**
 * Why the ship cannot dock at the town beside her, or at the outpost when no town is near. Silent
 * under a plotted course, which docks or passes by itself, and while she is sailing away.
 */
export function quayAdvice(ship: Reading) {
  if (ship.target) return '';
  const outpost = ship.range < 1200 ? null : outpostNear(ship.pos, 1200);
  if (ship.range >= 1200 && !outpost) return '';
  const { approach } = outpost?.outpost ?? ship.nearby.town;
  const range = outpost?.range ?? ship.range;
  const towards = Math.atan2(approach.x - ship.pos.x, approach.z - ship.pos.z);
  const leaving = ship.speed >= 1 && range > 200 && Math.cos(towards - ship.headingRad) < 0;
  return leaving ? '' : dockingAdvice(ship, range, outpost?.outpost.name);
}
