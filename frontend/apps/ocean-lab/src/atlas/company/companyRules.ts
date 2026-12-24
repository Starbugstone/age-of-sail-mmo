import data from '@shared/data/captain/officers.json';
import { distance } from '../geography';
import { measured, ranks, type LogState, type Measure } from '../captainLog/logRules';
import { traitById, traits } from './traits';

/**
 * The ship's company (docs/ships-company.md): who can sign on, what each officer does and asks.
 * Mirrors backend/src/Company/Officers.php; both pin shared/data/captain/company-parity.json.
 */
export type OfficerId =
  | 'pilot'
  | 'boatswain'
  | 'supercargo'
  | 'fisher'
  | 'gunner'
  | 'surgeon'
  | 'carpenter'
  | 'naturalist'
  | 'cook'
  | 'smuggler'
  | 'cartographer'
  | 'chaplain';
type Grows = 'miles' | 'sales' | 'crates' | 'parleys' | 'outposts' | 'finds' | 'bargains';
export type Occasion =
  'found' | 'hired' | 'home' | 'storm' | 'night' | 'sale' | 'unpaid' | 'grown' | 'catch' | 'toll' | 'outpost' | 'sight';
/** Percentages, kilograms, soldi and limits by name; each rule below reads its own. */
export interface Skill {
  readonly closeHauled?: number;
  readonly daylight?: boolean;
  readonly gather?: number;
  readonly turn?: number;
  readonly maxLoad?: number;
  readonly letters?: number;
  readonly cut?: number;
  readonly cratesPer?: number;
  readonly crateMinor?: number;
  readonly spaceKg?: number;
  readonly toll?: number;
  readonly minPairs?: number;
  readonly maxPairs?: number;
  readonly outpost?: number;
  readonly repairs?: number;
  readonly creatures?: number;
  readonly maxKn?: number;
  readonly galley?: number;
  readonly food?: boolean;
  readonly smallBuy?: number;
  readonly customs?: number;
  readonly places?: number;
  readonly byDay?: boolean;
  readonly smallSell?: number;
  readonly nightPlaces?: number;
  readonly signing?: number;
}
export interface Officer {
  readonly id: OfficerId;
  readonly name: string;
  readonly post: string;
  readonly home: string;
  readonly taverns: readonly string[];
  readonly signMinor: number;
  readonly wageMinor: number;
  readonly effects: Skill;
  readonly grows: Grows;
  readonly levels: readonly number[];
  readonly forks: readonly { id: string; name: string; effects: Skill; text: string }[];
  readonly strength: string;
  readonly price: string;
  readonly loves: string;
  readonly hates: string;
  readonly story: string;
  readonly lines: Readonly<Partial<Record<Occasion, string>>>;
  readonly hints: readonly { measure: Measure; count: number; text: string }[];
}
/** As the captain's row and a solo save keep it (App\Company\CompanyState). */
export interface Company {
  readonly rev: number;
  readonly crew: readonly OfficerId[];
  readonly met: readonly OfficerId[];
  readonly xp: Readonly<Partial<Record<OfficerId, number>>>;
  readonly forks: Readonly<Partial<Record<OfficerId, number>>>;
  readonly owed: number;
  readonly unpaid: boolean;
  readonly port: string | null;
  readonly finds: number;
  /** Silver paid at the last payday, in soldi. */
  readonly paid: number;
  /** The captain's own, kept with their callings (docs/commissions.md#traits). They need no pay. */
  readonly traits: readonly string[];
}
export interface Deed {
  readonly side?: string;
  readonly total?: number;
  readonly profit?: number | null;
  readonly units?: number;
}
interface Port {
  readonly id: string;
  readonly rank: number;
  readonly pos: { x: number; z: number };
}

export const terms = data;
export const officers = data.officers as readonly Officer[];
export const officerById = new Map(officers.map((o) => [o.id, o]));
export const emptyCompany: Company = {
  rev: 0,
  crew: [],
  met: [],
  xp: {},
  forks: {},
  owed: 0,
  unpaid: false,
  port: null,
  finds: 0,
  paid: 0,
  traits: [],
};
const change = (company: Company, next: Partial<Company>): Company => ({ ...company, ...next, rev: company.rev + 1 });
const percent = (amount: number, share = 0) => Math.floor((amount * share) / 100);

/** Aboard and paid: whether other rules, such as a story's options, may count on this officer. */
export const aboard = (company: Company, id: OfficerId) => !company.unpaid && company.crew.includes(id);
export const serving = (company: Company) => company.crew.filter((id) => aboard(company, id));

/** The renown each berth asks for, first to last. */
export const berthRenown = data.berthRanks.map((title) => ranks.find((r) => r.title === title)!.renown);
export const berths = (renown: number) => berthRenown.filter((need) => renown >= need).length;

/** 1 to 3. The speciality is chosen at 3. */
export const level = (company: Company, id: OfficerId) =>
  1 + officerById.get(id)!.levels.filter((need) => (company.xp[id] ?? 0) >= need).length;
export const mayChoose = (company: Company, id: OfficerId) =>
  level(company, id) === 3 && company.forks[id] === undefined;

function skillOf(id: OfficerId, fork?: number): Skill {
  const officer = officerById.get(id)!;
  return { ...officer.effects, ...(fork === undefined ? undefined : officer.forks[fork]!.effects) };
}
/** What this officer can do now, with the speciality chosen. Nothing when ashore or unpaid. */
export const skill = (company: Company, id: OfficerId): Skill | undefined =>
  aboard(company, id) ? skillOf(id, company.forks[id]) : undefined;
/** For an officer who minds how many pairs of guns are mounted. */
function armed(company: Company, id: OfficerId, gunPairs: number) {
  const s = skill(company, id);
  return s && gunPairs >= (s.minPairs ?? 0) && gunPairs <= (s.maxPairs ?? 99) ? s : undefined;
}

/** An effect that is a number, as the captain's own traits add to it. */
type Amount = { [K in keyof Skill]-?: Skill[K] extends number | undefined ? K : never }[keyof Skill];
const own = (company: Company, effect: Amount) =>
  company.traits.reduce((sum, id) => sum + (traitById.get(id)?.effects[effect] ?? 0), 0);

/** Hold taken by the officers' gear, in kg. Negative when somebody found room. It is theirs, paid or not. */
export const spaceKg = (company: Company) =>
  company.crew.reduce((sum, id) => sum + (skillOf(id, company.forks[id]).spaceKg ?? 0), own(company, 'spaceKg'));

/** Officers whose work the ship's movement feels, three bits each: aboard, first speciality, second. */
const atSea = ['pilot', 'boatswain', 'naturalist', 'cartographer'] as const;
/** The pilot stays below since the ship made sail in the dark. */
export const asleep = 1 << 12;
/** Traits that work at sea have one bit each, from here on. */
const firstTrait = 13;
const seaTraits = traits.flatMap(({ effects, bit }) =>
  bit === undefined ? [] : [{ effects, bit: 1 << (firstTrait + bit) }],
);
const carried = (hands: number, effect: Amount) =>
  seaTraits.reduce((sum, t) => sum + (hands & t.bit ? (t.effects[effect] ?? 0) : 0), 0);
/** The naturalist, the cartographer and the traits like them: nothing they do moves the ship. */
export const lookoutHands = seaTraits
  .filter(({ effects: e }) => e.places || e.nightPlaces || e.creatures)
  .reduce((hands, t) => hands | t.bit, 0o7700);
/** The pilot's edge holds from the wind to this angle off it. */
const closeDeg = 65;
export const darkBelowDeg = -6;

/** The officers at work under this load and the captain's own traits, as `hands` in the server's answers has them. */
export function handsOf(company: Company, loadPermille: number) {
  let hands = company.traits.reduce((bits, id) => {
    const bit = traitById.get(id)?.bit;
    return bit === undefined ? bits : bits | (1 << (firstTrait + bit));
  }, 0);
  atSea.forEach((id, i) => {
    const s = skill(company, id);
    if (!s || loadPermille > (s.maxLoad ?? 1000)) return;
    const fork = company.forks[id];
    hands |= (1 | (fork === undefined ? 0 : 2 << fork)) << (3 * i);
  });
  return hands;
}
/** Reads `hands` back: what this officer does for the ship now. */
export function atWork(hands: number, id: (typeof atSea)[number]): Skill | undefined {
  const bits = hands >> (3 * atSea.indexOf(id));
  if (!(bits & 1)) return;
  const s = skillOf(id, bits & 2 ? 0 : bits & 4 ? 1 : undefined);
  return id === 'pilot' && hands & asleep && s.daylight ? undefined : s;
}
/** Making sail from rest decides whether the pilot takes the watch. */
export const makeSail = (hands: number, dark: boolean) => (dark ? hands | asleep : hands & ~asleep);
/** How far places are logged, in percent of the usual distance. */
export function placesPercent(hands: number, dark: boolean) {
  const s = atWork(hands, 'cartographer');
  const eyes = carried(hands, 'places') + (dark ? carried(hands, 'nightPlaces') : 0);
  return 100 + eyes + (!s || (dark && s.byDay) ? 0 : s.places!);
}
/** How far a creature is known, in percent of the usual distance. */
export function creaturesPercent(hands: number, knots: number) {
  const s = atWork(hands, 'naturalist');
  return 100 + carried(hands, 'creatures') + (!s || knots > s.maxKn! ? 0 : s.creatures!);
}
/** The hull as the pilot, the boatswain and the captain sail it. */
export function workedHull<
  H extends {
    readonly accelTimeSec: number;
    readonly maxYawRateRadS: number;
    readonly polar: { readonly twaDeg: readonly number[]; readonly speedFactor: readonly number[] };
  },
>(hull: H, hands: number): H {
  const boatswain = atWork(hands, 'boatswain');
  const gather = (boatswain?.gather ?? 0) + carried(hands, 'gather');
  const turn = (boatswain?.turn ?? 0) + carried(hands, 'turn');
  const edge = (atWork(hands, 'pilot')?.closeHauled ?? 0) + carried(hands, 'closeHauled');
  if (!gather && !turn && !edge) return hull;
  return {
    ...hull,
    accelTimeSec: (hull.accelTimeSec * (100 - gather)) / 100,
    maxYawRateRadS: (hull.maxYawRateRadS * (100 + turn)) / 100,
    polar: {
      ...hull.polar,
      speedFactor: hull.polar.speedFactor.map((factor, i) =>
        edge && hull.polar.twaDeg[i]! <= closeDeg ? (factor * (100 + edge)) / 100 : factor,
      ),
    },
  };
}

/** What the smuggler, the chaplain and the captain take off or add at this port, in percent. */
export interface Haggle {
  readonly buy?: number;
  readonly sell?: number;
}
export function haggleAt(company: Company, gunPairs: number, portRank: number): Haggle | undefined {
  if (portRank < terms.smallPortRank) return;
  const buy = (skill(company, 'smuggler')?.smallBuy ?? 0) + own(company, 'smallBuy');
  const sell = (armed(company, 'chaplain', gunPairs)?.smallSell ?? 0) + own(company, 'smallSell');
  return buy || sell ? { ...(buy && { buy }), ...(sell && { sell }) } : undefined;
}
export const haggled = (total: number, side: 'buy' | 'sell', haggle?: Haggle) =>
  side === 'buy' ? total - percent(total, haggle?.buy) : total + percent(total, haggle?.sell);
/** What an outpost pays on top. */
export function haggleOffshore(company: Company, gunPairs: number): Haggle | undefined {
  const sell = (armed(company, 'surgeon', gunPairs)?.outpost ?? 0) + own(company, 'outpost');
  return sell ? { sell } : undefined;
}
/** Crates in the net, with the fishing master's own and the captain's. */
export function haul(company: Company, units: number) {
  const more = (per?: number) => (per ? Math.floor(units / per) : 0);
  return units + more(skill(company, 'fisher')?.cratesPer) + more(own(company, 'cratesPer'));
}

function learn(company: Company, learnt: Partial<Record<Grows, number>>): Company['xp'] {
  const xp = { ...company.xp };
  for (const id of company.crew) xp[id] = (xp[id] ?? 0) + (learnt[officerById.get(id)!.grows] ?? 0);
  return xp;
}
/** What a deed means for the officers: shares owed at the next payday, and what they learn. */
export function worked(company: Company, command: string, deed: Deed, portRank: number): Company {
  if (!company.crew.length || company.unpaid) return company;
  const profit = Math.max(0, deed.profit ?? 0);
  const small = portRank >= terms.smallPortRank;
  // A crate at a time teaches nobody anything.
  const deal = (deed.total ?? 0) >= terms.dealMinor ? 1 : 0;
  const learnt: Partial<Record<Grows, number>> = {};
  let owed = 0;
  if (command === 'fishing' && deed.side === 'haul') {
    owed = (deed.units ?? 0) * (skill(company, 'fisher')?.crateMinor ?? 0);
    learnt.crates = deed.units ?? 0;
  } else if (command === 'outpost' || (command === 'market' && deed.side === 'sell')) {
    owed = percent(profit, skill(company, 'supercargo')?.cut);
    learnt.sales = profit > 0 ? deal : 0;
    if (command === 'outpost') learnt.outposts = deal;
    else if (portRank === terms.greatPortRank) owed += percent(deed.total ?? 0, skill(company, 'smuggler')?.customs);
    else if (small) learnt.bargains = deal;
  } else if (command === 'market' && small) {
    learnt.bargains = deal;
  } else if (['toll', 'signal', 'kraken_prize'].includes(command)) {
    learnt.parleys = 1;
  }
  const xp = learn(company, learnt);
  return owed || company.crew.some((id) => xp[id] !== company.xp[id])
    ? change(company, { owed: company.owed + owed, xp })
    : company;
}

const metresPer100Nmi = 185_200;
/** What an officer asks for 100 nautical miles before the cook has a word. Lower once settled in. */
export const wage = (company: Company, id: OfficerId) => {
  const rate = officerById.get(id)!.wageMinor;
  return level(company, id) === 1 ? rate : percent(rate, terms.settledWagePercent);
};
/** Wages for a passage of this length. */
export function wages(company: Company, metres: number, food: boolean) {
  const galley = skill(company, 'cook');
  const fed = galley && (food || !galley.food) ? galley.galley! : 0;
  const table = own(company, 'galley');
  return company.crew.reduce((sum, id) => {
    const rate = percent(wage(company, id), 100 - table - (id === 'cook' ? 0 : fed));
    return sum + Math.floor((rate * metres) / metresPer100Nmi);
  }, 0);
}
/** Everyone found, with whoever waits in this port. */
export const metAt = (company: Company, port: string): OfficerId[] => [
  ...new Set([...company.met, ...officers.filter((o) => o.taverns.includes(port)).map((o) => o.id)]),
];
/**
 * Docking in a new port: wages for the distance since the last payday, then what the purse can pay
 * of everything owed. Unpaid officers earn, learn and do nothing, so a debt never grows.
 */
export function payday(
  company: Company,
  port: string,
  metres: number,
  finds: number,
  food: boolean,
  purse: number,
): { company: Company; paid: number } {
  let { owed, xp } = company;
  if (company.crew.length && !company.unpaid) {
    const length = Math.min(Math.floor(metres), (metresPer100Nmi * terms.maxPaydayNmi) / 100);
    owed += wages(company, length, food);
    xp = learn(company, {
      miles: Math.floor((100 * length) / metresPer100Nmi),
      finds: Math.max(0, finds - company.finds),
    });
  }
  const paid = Math.min(purse, owed);
  const next = { port, met: metAt(company, port), finds, xp, owed: owed - paid, unpaid: owed > paid, paid };
  return { company: change(company, next), paid };
}
export const lettersDue = (company: Company) =>
  (skill(company, 'supercargo')?.letters ?? 0) + own(company, 'letters');
/**
 * The large ports whose prices reach the ship here: a few neighbours, taken in turn, but not
 * the one the ship comes from.
 */
export function letters(
  company: Company,
  here: Port,
  from: string | null,
  ports: readonly Port[],
  now: number,
): string[] {
  const near = ports
    .filter((p) => p.rank < terms.smallPortRank && p.id !== here.id && p.id !== from)
    .map((p) => ({ id: p.id, away: distance(p.pos, here.pos) }))
    .sort((a, b) => a.away - b.away)
    .slice(0, terms.letterPorts);
  const turn = Math.floor(now / 3_600_000 / terms.letterHours);
  return Array.from({ length: lettersDue(company) }, (_, i) => near[(turn + i) % near.length]!.id);
}

/** What an officer asks before coming aboard. */
export const signFee = (company: Company, id: OfficerId) =>
  percent(officerById.get(id)!.signMinor, 100 - own(company, 'signing'));

/** Why this officer cannot sign on here, or an empty string. */
export function hireProblem(company: Company, id: OfficerId, port: string, portRank: number, renown: number) {
  const { name, taverns } = officerById.get(id)!;
  if (company.crew.includes(id)) return name + ' is already aboard.';
  if (!taverns.includes(port) && !(company.xp[id] !== undefined && portRank === terms.greatPortRank))
    return name + ' is not in this port.';
  if (company.unpaid) return 'Pay your officers first. Word gets round.';
  if (company.crew.length >= berths(renown))
    return 'Every berth is taken. Put an officer ashore, or earn a higher rank.';
  return '';
}
export const hire = (company: Company, id: OfficerId, port: string, finds: number) =>
  change(company, {
    crew: [...company.crew, id],
    met: [...new Set([...company.met, id])],
    xp: { ...company.xp, [id]: company.xp[id] ?? 0 },
    port,
    finds,
    paid: 0,
  });
export const release = (company: Company, id: OfficerId) =>
  change(company, { crew: company.crew.filter((other) => other !== id) });
export const specialise = (company: Company, id: OfficerId, fork: number) =>
  change(company, { forks: { ...company.forks, [id]: fork } });
export const settle = (company: Company) => change(company, { owed: 0, unpaid: false });

/** What people say of an officer not yet found, once the captain has seen enough to hear it. */
export const hintFor = (officer: Officer, log: LogState) =>
  officer.hints.filter((h) => measured(log, h.measure) >= h.count).at(-1)?.text;
