import type { InjectionKey, Ref } from 'vue';
import type { ShipMark, Town } from './chart';
import { distance } from './geography';
import { ladderProceeds, type Buyer } from './leads';
import type { Band, PublicQuote } from './markets';
import { portRange } from './portSearch';

/**
 * Presentation rules of the trade desk (PortMarket.vue, TradeLedger.vue, OrderSlip.vue): pure, so
 * the ranking, wording and arithmetic shown to the player are unit-tested. Amounts are soldi.
 */

/** Trading opens within this distance of the quay, as the server's dock check. */
export const QUAY_RANGE_M = 475;
export const silver = (minor: number) => (minor / 100).toFixed(2);
/** A signed amount with a true minus sign: +2.76, −1.20, ±0.00. */
export const signed = (minor: number) => (minor > 0 ? '+' : minor < 0 ? '−' : '±') + silver(Math.abs(minor));
export const tonnes = (kg: number) =>
  (kg / 1000).toLocaleString('en', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The quay's mooring point, as chart.ts measures it (kept here so this module stays free of the chart). */
export const quayPoint = (town: Town) => ({
  x: (town.landing.x + town.approach.x) / 2,
  z: (town.landing.z + town.approach.z) / 2,
});

export type QuayStatus = { open: boolean; pill: string; reasons: string[] };
/** Whether the ship may trade here, and if not what it must do first. */
export function quayStatus(ship: ShipMark | undefined, town: Town, online: boolean): QuayStatus {
  const reasons: string[] = [];
  if (!ship) reasons.push('bring your ship to the quay');
  else {
    const metres = distance(ship.pos, quayPoint(town));
    if (metres >= QUAY_RANGE_M) reasons.push('come within ' + QUAY_RANGE_M + ' m (' + portRange(metres) + ' away)');
    if ((ship.speed ?? Infinity) >= 1) reasons.push('slow below 1 kn');
    if (ship.sails !== 'furled') reasons.push('furl sails');
    if (ship.anchored) reasons.push('weigh anchor and moor');
    if (ship.rowing) reasons.push('ship the oars');
    if (online && !ship.epoch) reasons.push('rejoin the shared sea');
  }
  const open = reasons.length === 0;
  return { open, pill: open ? 'Moored · trading open' : 'Prices only · trade at the quay', reasons };
}
/** "Furl sails · slow below 1 kn · come within 475 m": the reasons as one sentence for the slip. */
export function quayAdvice(status: QuayStatus) {
  if (status.open) return '';
  const text = status.reasons.join(' · ');
  return 'To trade here, ' + text + '.';
}

export type Role = 'Local export' | 'Local import' | 'Made here' | 'Wanted here';
export function roleOf(
  market: { supply: string; demand: string; makes: string[]; wants: string[] },
  id: string,
): Role | null {
  if (id === market.supply) return 'Local export';
  if (id === market.demand) return 'Local import';
  if (market.makes.includes(id)) return 'Made here';
  return market.wants.includes(id) ? 'Wanted here' : null;
}
/** Cheap here (an export or a made good) or dear here (an import or a wanted good). */
export const roleKind = (role: Role) => (role === 'Local export' || role === 'Made here' ? 'cheap' : 'dear');

export const stockText = (band: Band) =>
  band === 'plenty' ? 'Plenty in stock' : band === 'low' ? 'Low stock' : 'Scarce stock';

export type Versus = { band: 'below' | 'near' | 'above'; pct: number; chip: string; average: number };
/** The local posted mid price against the map average, in whole percent: ▼ cheap, ▲ dear. */
export function versusAverage(prices: PublicQuote, average: number | undefined): Versus | null {
  if (!average) return null;
  const pct = Math.round((100 * (Math.floor((prices.buy + prices.sell) / 2) - average)) / average);
  const band = pct <= -5 ? 'below' : pct >= 5 ? 'above' : 'near';
  const chip = band === 'near' ? '≈ Near average' : (band === 'below' ? '▼ ' : '▲ ') + Math.abs(pct) + '% ' + band;
  return { band, pct, chip, average };
}

export type LeadSort = 'trip' | 'hop';
/** A captain who has yet to sell at a profit: the ledger opens on the sales closest to hand. */
export const firstTradeKey: InjectionKey<Readonly<Ref<boolean>>> = Symbol('firstTrade');
/** What a lead earns: its profit, or its proceeds when the stack's cost is unrecorded. */
export const leadValue = (b: Buyer) => b.profit ?? b.proceeds;
const rate = (b: Buyer) => leadValue(b) / Math.max(1, b.km);
/** The buyer a row shows: the most silver for Best trip, the most silver per km for Short hops. */
export function pickLead(buyers: readonly Buyer[] | undefined, sort: LeadSort): Buyer | null {
  let best: Buyer | null = null;
  for (const b of buyers ?? []) {
    if (leadValue(b) <= 0) continue;
    const better = !best
      ? true
      : sort === 'trip'
        ? leadValue(b) > leadValue(best) || (leadValue(b) === leadValue(best) && b.km < best.km)
        : rate(b) > rate(best) || (rate(b) === rate(best) && leadValue(b) > leadValue(best));
    if (better) best = b;
  }
  return best;
}
/** Goods ranked by their shown lead (most first, by the sort's measure), then the rest by name. */
export function rankByLead<T extends { name: string; lead: Buyer | null }>(rows: readonly T[], sort: LeadSort): T[] {
  const score = (b: Buyer) => (sort === 'trip' ? leadValue(b) : rate(b));
  return [...rows].sort((a, b) =>
    a.lead && b.lead
      ? score(b.lead) - score(a.lead) || a.name.localeCompare(b.name, 'en')
      : a.lead
        ? -1
        : b.lead
          ? 1
          : a.name.localeCompare(b.name, 'en'),
  );
}
/** Why a listed good shows no lead. */
export function noLeadNote(role: Role | null, rangeKm: number, affordable: boolean, unit: string) {
  if (role && roleKind(role) === 'dear') return 'Dear here: a place to sell, not buy';
  if (!affordable) return 'No room or silver for one ' + unit;
  return 'No profitable buyer you know within ' + portRange(rangeKm * 1000);
}

/** Best, Half and Max (All when selling): the quantities one tap away. */
export function presets(side: 'buy' | 'sell', max: number, best: number | null) {
  const out: { label: string; units: number; best?: true }[] = [];
  if (max < 1) return out;
  if (best !== null && best >= 1 && (side === 'buy' ? best <= max : best < max))
    out.push({ label: 'Best ' + best.toLocaleString('en'), units: best, best: true });
  if (max >= 2) out.push({ label: 'Half', units: Math.floor(max / 2) });
  out.push({ label: (side === 'buy' ? 'Max ' : 'All ') + max.toLocaleString('en'), units: max });
  return out;
}

/** The average unit price of an order and how far bulk moved it from the posted price. */
export function bulkSummary(units: number, total: number, posted: number) {
  const average = total / units;
  const bulk = posted ? (100 * (total - units * posted)) / (units * posted) : 0;
  const note = Math.abs(bulk) < 0.05 ? 'posted price' : (bulk > 0 ? '+' : '−') + Math.abs(bulk).toFixed(1) + '% bulk';
  return { average, bulk, note };
}

/** Where the cargo would sell: a lead buyer, or another port the captain chose. */
export type Destination = {
  port: string;
  km: number;
  /** Posted price of the next unit sold there. */
  sell: number;
  roomBand: Band;
  /** Whole-sale proceeds there for n units, or null when they cannot be priced. */
  proceeds: (units: number) => number | null;
  /** The most units it has room for, when known. */
  cap: number | null;
  /** The quantity whose last unit still pays, when known. */
  best: number | null;
  /** Priced at the posted price for every unit (a remote board online), not along its curve. */
  estimate: boolean;
  /** A lead's own cost here for its quantity, priced on this quay's curve (the server's, online). */
  leadCost: { units: number; cost: number } | null;
};
export function buyerDestination(b: Buyer): Destination {
  return {
    port: b.port,
    km: b.km,
    sell: b.sell,
    roomBand: b.roomBand,
    proceeds: (n) => ladderProceeds(b.ladder, n),
    cap: b.cap,
    best: b.profitableUnits ?? b.units,
    estimate: false,
    leadCost: b.cost === null ? null : { units: b.units, cost: b.cost },
  };
}

/** "Price moved: 297.63 → 305.20 (+2.5%)." */
export function priceMoveText(from: number, to: number) {
  const pct = from ? (100 * (to - from)) / from : 0;
  return (
    'Price moved: ' +
    silver(from) +
    ' → ' +
    silver(to) +
    ' (' +
    (pct > 0 ? '+' : pct < 0 ? '−' : '±') +
    Math.abs(pct).toFixed(1) +
    '%).'
  );
}

export const tooMany = (side: string, most: number) =>
  `The market changed before the order filled. You can now ${side} ${most} at most.`;
/** Why an open offer ends on a reloaded board, or null while it still stands. Accept never outlives its price. */
export function offerEnded(
  now: { total: number | null; most: number } | null,
  offer: { to: number; order: { side: string; units: number } },
) {
  if (!now) return null;
  if (now.most < offer.order.units) return tooMany(offer.order.side, now.most);
  return now.total === offer.to ? null : 'The price moved again. Check the new total before you order.';
}

/** A short "+44 aboard" or "+23.14" stamp for the row after a fill. */
export function fillStamp(side: 'buy' | 'sell', units: number, profit: number | null, proceeds: number) {
  if (side === 'buy') return '+' + units.toLocaleString('en') + ' aboard';
  return profit === null ? '+' + silver(proceeds) : signed(profit);
}

/** A good the ledger lists under "Buy here". */
export type BuyRow = {
  id: string;
  name: string;
  role: Role | null;
  event: string | null;
  stock: string;
  buy: number;
  versus: Versus | null;
  lead: Buyer | null;
  leadName: string;
  /** Sailing time to the lead in the wind now, or '' when it cannot be told. */
  leadTime: string;
  note: string;
};
/** A stack aboard, under "Your cargo". */
export type HeldRow = {
  id: string;
  name: string;
  amount: string;
  /** "Paid 1.87 each", or "Cost unknown" when the stack's cost was never recorded. */
  paid: string;
  /** This port's posted sell price, or null when it does not trade the good. */
  sell: number | null;
  /** Selling what this quay can take now: profit against the price paid, or proceeds when the cost is unknown. */
  here: { units: number; proceeds: number; profit: number | null } | null;
  best: Buyer | null;
  bestName: string;
  bestTime: string;
  /** The best other buyer earns more than selling here. */
  better: boolean;
};
export type LedgerPick = { id: string; group: 'held' | 'buy' };

/** Container widths and heights the trade desk's layout turns on, in ems of its own font (tradeDesk.css). */
export const SINGLE_PANE_EM = 36;
export const SHORT_PANE_EM = 26;
/**
 * The desk's layout from its content box: width alone decides one pane (the slip is a sheet over
 * the ledger) or two; height alone decides density. A short, wide window stays split.
 */
export function deskLayout(widthPx: number, heightPx: number, fontPx: number) {
  const em = fontPx > 0 ? fontPx : 14;
  const single = widthPx > 0 && widthPx <= SINGLE_PANE_EM * em;
  const short = heightPx > 0 && heightPx <= SHORT_PANE_EM * em;
  return { single, short, compact: single || short };
}

/**
 * The quantity field as typed. `null` follows the suggested quantity; an empty string is a field
 * cleared to type a new number, which is no quantity yet (NaN) rather than the suggestion again.
 */
export function typedUnits(text: string | number | null, suggested: number) {
  if (text === null) return suggested;
  if (text === '') return NaN;
  const n = Number(text);
  return Number.isSafeInteger(n) ? n : NaN;
}

/** "▼ 36% below" as the mark and the word after it, so a narrow row can show "▼ 36%" alone. */
export function chipParts(chip: string): [string, string] {
  const at = chip.lastIndexOf(' ');
  return at < 1 ? [chip, ''] : [chip.slice(0, at), chip.slice(at)];
}

/** "Moored · trading open" as its short word and the rest, so a narrow header can show the word alone. */
export function pillParts(pill: string): [string, string] {
  const at = pill.indexOf(' · ');
  return at < 0 ? [pill, ''] : [pill.slice(0, at), pill.slice(at)];
}
