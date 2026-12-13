import type { Vec2 } from '@aos/contracts';
import {
  contracts,
  patrol,
  type Assignment,
  type ContractKind,
  type TradeLabData,
  type TradeLabSnapshot,
} from '@aos/trade-lab';
import { routeDistance } from './route';

export const notices = {
  rescue: {
    role: 'Rescue',
    source: 'Lightkeeper of Cala Velastra',
    story:
      '“A mast came ashore at first light. Three of the crew got away in a boat. Look for their red and white flag.”',
    task:
      'Come within ' +
      contracts.rescue.rangeM +
      ' m and slow to ' +
      contracts.rescue.maxSpeedKn +
      ' kn. Throw a line, hold steady for ' +
      contracts.rescue.transferSec +
      ' seconds and bring the survivors to either port.',
    bonus: 'Dock within ' + contracts.rescue.quickReturnSec / 60 + ' minutes of taking them aboard.',
  },
  catch: {
    role: 'Fishing',
    source: 'Lucia, keeper of the Salt Bell',
    story:
      '“Two crews have come in hungry. I’ve got a fire on the quay and a pot full of saffron. Bring me the catch.”',
    task:
      'Haul ' +
      contracts.catch.units +
      ' baskets at either fishing ground after accepting. Dock at Torre Grigia with that many in the hold. The inn takes ' +
      contracts.catch.units +
      ' on arrival.',
    bonus: 'Land ' + contracts.catch.bonusHaul + ' baskets or more in one haul.',
  },
  warrant: {
    role: 'Privateer',
    source: 'Harbourmaster of Velastra',
    story:
      '“The Red Kestrel has the south passage to herself. My skippers won’t put out until someone breaks her hold on it.”',
    task: 'Defeat the raider or force her to withdraw with Menace, then dock at Velastra. Paying for passage won’t clear the warrant.',
    bonus: 'Take the Kestrel as a prize by boarding.',
  },
} as const;

export interface Destination {
  name: string;
  pos: Vec2;
  port?: string;
  hunt?: boolean;
}

export const pirateDestination: Destination = { name: 'pirate patrol', pos: patrol.centre, hunt: true };

export function remainingTime(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

/** Recommend a route from the current survey. The ink in the player's chart only changes on request. */
export function contractDestinations(
  kind: ContractKind,
  snapshot: TradeLabSnapshot,
  data: TradeLabData,
  ship: Vec2,
): Destination[] {
  const { active, canBrowse, site, ready, target } = snapshot.contracts;
  if (!canBrowse && active?.kind !== kind) return [];
  const nearest = (a: Destination, b: Destination) => routeDistance(ship, a.pos) - routeDistance(ship, b.pos);
  if (active?.kind === kind && ready) {
    return data.settlements
      .filter((p) => !target || p.id === target)
      .map((p) => ({ name: p.name, pos: p.harbour, port: p.id }))
      .sort(nearest);
  }
  switch (kind) {
    case 'rescue':
      return site ? [site] : [];
    case 'warrant':
      return [pirateDestination];
    case 'catch':
      return data.grounds
        .filter((g) => g.charted && snapshot.fishing.openGrounds.includes(g.id))
        .map((g) => ({ name: g.name, pos: g.centre }))
        .sort(nearest);
  }
}

export function contractObjective(active: Assignment, s: TradeLabSnapshot): string {
  const c = s.contracts;
  if (c.atDestination) return 'At the quay · Ready to deliver';
  if (active.kind === 'rescue') {
    if (active.landedAt !== undefined) return 'Survivors ashore · Dock to collect your fee';
    if (active.aboardAt !== null)
      return 'Three aboard · Dock at either port' + (c.returnSec ? ' · Bonus ' + remainingTime(c.returnSec) : '');
    if (active.lineAt !== null) return 'Line fast · Hold steady';
    if (!c.site || c.distanceM === null) return 'Find the red and white flag.';
    if (c.distanceM > 100) return 'Find ' + c.site.name + ' · Red and white flag';
    return c.site.name + ' · ' + Math.ceil(c.distanceM) + ' m · ' + (c.lineRefusal || 'Boat in reach');
  }
  if (active.kind === 'warrant') {
    if (active.proof) return 'Warrant fulfilled · Dock at Velastra';
    if (s.patrol.hull < patrol.minimumHull) return 'Repair at a shipyard before the hunt.';
    if (s.patrol.cooldownSec) return 'The Kestrel returns in ' + remainingTime(s.patrol.cooldownSec);
    return 'Defeat the Kestrel or use Menace.';
  }
  if (c.ready) return 'Dock at Torre Grigia · ' + contracts.catch.units + ' baskets due';
  if (active.caught === contracts.catch.units)
    return 'Put ' + contracts.catch.units + ' baskets of fresh fish in the hold.';
  if (!s.fishing.cast && !s.fishing.openGrounds.length)
    return 'The banks are resting. Check back when fish are running.';
  return 'Fresh fish hauled · ' + active.caught + ' of ' + contracts.catch.units + ' baskets';
}
