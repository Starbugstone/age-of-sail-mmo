import { isInNoGoSector, type Vec2 } from '@aos/contracts';
import { distance, ports } from '../geography';
import { planned, type CargoPlan } from '../cargoPlan';
import { fishingGrounds, groundKindLabel, nearestBank } from '../fishing';
import { outposts } from '../outposts';
import { pointsOfInterest } from '../pointsOfInterest';
import { portRange } from '../portSearch';
import { regionOf } from '../regionalEvents';
import type { Reading } from '../sailing';
import { QUAY_RANGE_M } from '../tradeDesk';
import { sunlight } from '../sun';
import { landmarks } from '../town';
import { goals, has, isGreatPort, measured, sight, type Goal, type LogState } from './logRules';

/** The next thing to do about a goal, and where, when it is a place. */
export interface Step {
  readonly text: string;
  readonly place?: { readonly name: string; readonly at: Vec2; readonly range: number };
}
export type Bearings = Pick<
  Reading,
  | 'pos'
  | 'utcMs'
  | 'phase'
  | 'range'
  | 'contacts'
  | 'laden'
  | 'nearby'
  | 'sails'
  | 'headingRad'
  | 'windFromRad'
  | 'noGoHalfAngleRad'
>;

const open = (log: LogState, online: boolean) => goals.filter((g) => (online || !g.online) && !has(log, 'goal', g.id));

export function progress(log: LogState, goal: Goal) {
  const reached = has(log, 'goal', goal.id);
  return { reached, now: reached ? goal.target : Math.min(measured(log, goal.measure), goal.target) };
}

/** The goal on the tracker: the captain's own choice, else the opening chapter in order, else the closest to done. */
export function trackedGoal(log: LogState, online: boolean, chosen: string | null): Goal | undefined {
  const left = open(log, online);
  const own = left.find((g) => g.id === chosen);
  if (own) return own;
  const share = (g: Goal) => progress(log, g).now / g.target;
  return (
    left.find((g) => g.path === 'chapter') ??
    left.reduce<Goal | undefined>((best, g) => (best && share(best) >= share(g) ? best : g), undefined)
  );
}

function nearest<T>(from: Vec2, all: readonly T[], at: (item: T) => Vec2, wanted: (item: T) => boolean) {
  let found: T | undefined;
  let range = Infinity;
  for (const item of all) {
    const away = distance(at(item), from);
    if (away < range && wanted(item)) [found, range] = [item, away];
  }
  return found && { item: found, range };
}

function toPort({ pos, sails }: Bearings, verb: string, wanted: (id: string) => boolean, about = ''): Step {
  const found = nearest(
    pos,
    ports,
    (p) => p,
    (p) => wanted(p.town.id),
  );
  if (!found) return { text: 'No such port is left on the chart.' };
  const { name, approach } = found.item.town;
  if (found.range < QUAY_RANGE_M)
    return {
      text: 'You are off ' + name + '. ' + (sails === 'furled' ? 'Dock' : 'Furl the sails and dock') + ' here.',
    };
  return { text: verb + ' ' + name + about + '.', place: { name, at: approach, range: found.range } };
}

/** Hours until the sun is six degrees down, to the nearest half hour. */
function darkIn({ pos, utcMs }: Bearings) {
  for (let half = 1; half < 48; half++)
    if (sunlight(utcMs + half * 1_800_000, pos).elevationDeg < sight.nightBelowDeg) return half / 2;
  return 24;
}

/** The nearest crew to speak to, and whether she is in range. */
export function toCrew(
  { contacts }: Bearings,
  faction: 'Merchants' | 'Pirates' | null,
  act: string,
  met: readonly number[] = [],
): Step {
  const crews = contacts.filter((c) => (!faction || c.passage?.faction === faction) && !met.includes(c.id));
  const crew = crews.reduce<(typeof crews)[number] | undefined>((a, b) => (a && a.range <= b.range ? a : b), undefined);
  const who = faction === 'Pirates' ? 'pirate' : faction ? 'merchant' : 'ship';
  if (!crew) return { text: 'No ' + (met.length ? 'other ' : '') + who + ' in sight. The coast lanes are busiest.' };
  return {
    text:
      crew.range > 1500
        ? crew.name + ' is ' + portRange(crew.range) + ' off. Come within 1,500 m.'
        : crew.name + ' is in hailing range. Open Ships ' + act + '.',
  };
}

/** Where the cargo aboard is bound, once the captain has loaded for a buyer. */
function delivery(ship: Bearings, plan?: CargoPlan): Step | undefined {
  const buyer = ship.laden ? planned(plan) : undefined;
  if (!buyer) return undefined;
  if (distance(buyer.quay, ship.pos) < QUAY_RANGE_M)
    return { text: 'Sell the ' + buyer.good + ' here, in the market.' };
  return {
    text: 'Sell the ' + buyer.good + ' at ' + buyer.name + '.',
    place: { name: buyer.name, at: buyer.at, range: distance(buyer.at, ship.pos) },
  };
}

/** `plan`: the buyer the captain last loaded for. */
export function nextStep(goal: Goal, log: LogState, ship: Bearings, plan?: CargoPlan): Step {
  switch (goal.measure) {
    case 'sailed':
      // A captain who traded before ever sailing has a place to sail to.
      if (ship.sails === 'furled')
        return delivery(ship, plan) ?? { text: 'Raise sail, or choose a port on the chart.' };
      if (isInNoGoSector(ship.headingRad, ship.windFromRad, ship.noGoHalfAngleRad))
        return { text: 'The wind is dead ahead. Turn until the sails fill.' };
      return { text: 'The sails are drawing. Let her gather way.' };
    case 'ports':
      return toPort(ship, 'Drop sail near', (id) => !has(log, 'port', id), ', then dock');
    case 'greatPorts':
      return toPort(ship, 'Call at', (id) => isGreatPort(id) && !has(log, 'port', id));
    case 'regions': {
      const seen = new Set([...log.entries.values()].filter((e) => e.kind === 'port').map((e) => regionOf(e.id)));
      return toPort(ship, 'Call at', (id) => !!regionOf(id) && !seen.has(regionOf(id)));
    }
    case 'landmarks': {
      const found = nearest(
        ship.pos,
        ports,
        (p) => p,
        (p) => isGreatPort(p.town.id) && !has(log, 'landmark', p.town.id),
      );
      if (!found) return { text: 'Every great landmark is in the log.' };
      const { id, name, approach } = found.item.town;
      return {
        text: 'Look for ' + (landmarks[id]?.name ?? 'the skyline') + ' at ' + name + '.',
        place: { name, at: approach, range: found.range },
      };
    }
    case 'places': {
      const found = nearest(
        ship.pos,
        pointsOfInterest,
        (p) => p.approach,
        (p) => !has(log, 'place', p.id),
      );
      if (!found) return { text: 'Every place of note is in the log.' };
      const { name, approach } = found.item;
      return { text: 'Pass close by ' + name + '.', place: { name, at: approach, range: found.range } };
    }
    case 'species':
      return { text: 'Keep to open water by day in a gentle sea, and watch for fins and birds.' };
    case 'nights':
      if (ship.phase === 'Night') return { text: 'It is dark. Stand a mile off the quay.' };
      return { text: 'Dark in about ' + darkIn(ship) + ' h. Be out of harbour by then.' };
    case 'catches':
    case 'fishUnits': {
      const bank = nearestBank(ship.pos, ship.utcMs);
      return bank.inside
        ? { text: bank.name + ' lies under the keel. Set the nets from the helm.' }
        : { text: 'Fish at ' + bank.name + '.', place: { name: bank.name, at: bank, range: bank.range } };
    }
    case 'groundKinds': {
      const found = nearest(
        ship.pos,
        fishingGrounds(ship.utcMs),
        (g) => g,
        (g) => !has(log, 'ground', g.kind),
      );
      if (!found) return { text: 'No new kind of ground is open today.' };
      const { name, kind } = found.item;
      return {
        text: 'Try ' + name + ' (' + groundKindLabel(kind).toLowerCase() + ').',
        place: { name, at: found.item, range: found.range },
      };
    }
    case 'outposts': {
      const found = nearest(
        ship.pos,
        outposts,
        (o) => o.approach,
        (o) => !o.closed && !has(log, 'outpost', o.id),
      );
      if (!found) return { text: 'Every garrison has been supplied.' };
      const { name, approach } = found.item;
      return {
        text: (ship.laden ? 'Lie off ' : 'Load grain, wine, oil or fish, then lie off ') + name + '.',
        place: { name, at: approach, range: found.range },
      };
    }
    case 'profitable':
    case 'profitMinor':
    case 'bestProfitMinor':
    case 'goods': {
      const { town } = ship.nearby;
      if (ship.laden === undefined) return { text: 'The market names the best buyer for each good.' };
      if (ship.laden)
        return delivery(ship, plan) ?? { text: 'Cargo aboard. The market book shows who pays best for it.' };
      return {
        text: 'Buy a cargo at ' + town.name + '. The market names the best buyer for each good.',
        // At the berth there is no course to set: the market is one button away.
        place: ship.range > 500 ? { name: town.name, at: town.approach, range: ship.range } : undefined,
      };
    }
    case 'hails':
      return toCrew(ship, null, 'to hail her');
    case 'warn':
    case 'esteem':
      return toCrew(ship, 'Merchants', 'to signal clear water');
    case 'report':
      return toCrew(ship, 'Pirates', 'to report her');
    case 'menace':
    case 'infamy':
    case 'plunderMinor':
      return toCrew(ship, 'Merchants', 'to demand tribute');
    case 'inform':
      return toCrew(ship, 'Pirates', 'to sell a route');
    case 'kraken':
      return { text: 'When the Kraken surfaces, answer the call and man the guns.' };
  }
}
