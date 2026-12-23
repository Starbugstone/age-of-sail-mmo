import { dockingAdvice } from './harbour';
import { remainingM } from './bound';
import type { Reading } from './sailing';

/** Two orders that need a stopped ship. The crew carries on from one tap; every rule still holds. */
export type StandingOrder = 'moor' | 'net';
export type OrderStep = 'wait' | 'anchor' | 'dock' | 'cast' | 'drop';

const DOCK_REACH_M = 475;
/** Farther to sail than this and she is only passing: no offer to stop here. */
const PASSING_M = 900;

/** The captain has set sail, taken the oars or plotted a course since: their order comes first. */
const underWay = (ship: Reading) => ship.sails !== 'furled' || ship.rowing || !!ship.target || ship.recovering;

function towardsQuay({ nearby, pos, headingRad, range }: Reading): boolean {
  return range < 200 || Math.cos(Math.atan2(nearby.x - pos.x, nearby.z - pos.z) - headingRad) > 0;
}

/** She has no course, or it ends close by. */
const bidesHere = (ship: Reading) =>
  !ship.target || (ship.following === null && remainingM(ship.pos, ship.legs) < PASSING_M);

/** Whether one tap can bring her to rest in reach of the quay and dock. */
export function canMoor(ship: Reading): boolean {
  if (!ship.nearby.town || ship.range >= DOCK_REACH_M || ship.recovering || ship.weighing) return false;
  if (!dockingAdvice(ship)) return false;
  if (ship.netsOut || (!ship.anchored && !towardsQuay(ship))) return false;
  return bidesHere(ship);
}

/** Whether one tap can bring her to rest on this ground and put the nets out. */
export function canNet(ship: Reading): boolean {
  return !!ship.fishOnceStopped && !ship.recovering && !ship.weighing && bidesHere(ship);
}

/** The next step of an order under way, from the ship's latest reading. */
export function orderStep(order: StandingOrder, ship: Reading): OrderStep {
  if (underWay(ship)) return 'drop';
  if (order === 'moor') {
    if (ship.range >= DOCK_REACH_M) return 'drop';
    if (ship.anchored) return ship.weighing ? 'wait' : 'anchor';
    return dockingAdvice(ship) ? 'wait' : 'dock';
  }
  if (!ship.activeGround || ship.netsOut) return 'drop';
  if (ship.canFish) return 'cast';
  return ship.activeGround.method === 'anchor' && !ship.anchored && ship.speed < 1 ? 'anchor' : 'wait';
}
