import { span } from './eventNotes';
import { goodsById } from './markets';

/**
 * The market moves feed (docs/api.md#market-moves): large orders other captains placed, and
 * regional market events (harvests, storms, blockades) once they start. The game reads it when it opens and about once a minute, never on
 * the movement poll. Everything the server sends is checked here before the HUD uses it.
 */
export type OrderMove = {
  readonly kind: 'order';
  readonly id: number;
  readonly atMs: number;
  readonly port: string;
  readonly portName: string;
  readonly commodity: string;
  readonly side: 'buy' | 'sell';
  readonly units: number;
  /** Signed basis points: −1200 is −12%. */
  readonly moveBp: number;
  /** Null when the account opted out: the feed calls them "a merchant". */
  readonly captain: string | null;
  readonly own: boolean;
};
/** What the feed says about a regional market event (docs/economy.md#regional-market-events). */
export type EventDetail = {
  readonly kind: string;
  readonly label: string;
  readonly region: string;
  readonly regionName: string;
  readonly startMs: number;
  readonly endMs: number;
};
/** A regional market event. `moveBp` is its full price shift; `event` is absent on entries older clients wrote. */
export type EventMove = {
  readonly kind: 'event';
  readonly id: number;
  readonly atMs: number;
  readonly port: string | null;
  readonly portName: string | null;
  readonly commodity: string | null;
  readonly moveBp: number | null;
  readonly event?: EventDetail;
};
export type MarketMove = OrderMove | EventMove;
export type Mine = {
  readonly watch: readonly string[];
  readonly carried: readonly string[];
  readonly seenId: number | null;
  /** The name the feed shows for this captain; null after the account opted out. */
  readonly name: string | null;
  readonly away: { readonly entries: readonly MarketMove[]; readonly more: boolean } | null;
};
export type MovesAnswer = {
  readonly moves: readonly MarketMove[];
  readonly mine: Mine | null;
  readonly watchLimit: number;
  readonly serverTimeMs: number;
};
export type Reason = 'carried' | 'watched';

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => Number.isSafeInteger(v);
const intOrNull = (v: unknown) => (v === null || isInt(v) ? v : undefined);
const textOrNull = (v: unknown) => (v === null || typeof v === 'string' ? v : undefined);
const strings = (v: unknown) => (Array.isArray(v) && v.every((s) => typeof s === 'string') ? v : undefined);

/** One entry, or null for a malformed entry or a kind this client does not know yet. */
export function parseMove(v: unknown): MarketMove | null {
  if (!isObject(v) || !isInt(v.id) || !isInt(v.atMs)) return null;
  const port = textOrNull(v.port),
    portName = textOrNull(v.portName),
    commodity = textOrNull(v.commodity),
    moveBp = intOrNull(v.moveBp);
  if (port === undefined || portName === undefined || commodity === undefined || moveBp === undefined) return null;
  if (v.kind === 'event') {
    const event = parseDetail(v.event);
    const move: EventMove = { kind: 'event', id: v.id, atMs: v.atMs, port, portName, commodity, moveBp };
    return event ? { ...move, event } : move;
  }
  const captain = textOrNull(v.captain);
  if (
    v.kind !== 'order' ||
    port === null ||
    portName === null ||
    commodity === null ||
    moveBp === null ||
    (v.side !== 'buy' && v.side !== 'sell') ||
    !isInt(v.units) ||
    v.units < 1 ||
    captain === undefined ||
    typeof v.own !== 'boolean'
  )
    return null;
  return {
    kind: 'order',
    id: v.id,
    atMs: v.atMs,
    port,
    portName,
    commodity,
    side: v.side,
    units: v.units,
    moveBp,
    captain,
    own: v.own,
  };
}

function parseDetail(v: unknown): EventDetail | null {
  if (!isObject(v)) return null;
  const { kind, label, region, regionName, startMs, endMs } = v;
  if (![kind, label, region, regionName].every((t) => typeof t === 'string' && t !== '')) return null;
  if (!isInt(startMs) || !isInt(endMs)) return null;
  return {
    kind: kind as string,
    label: label as string,
    region: region as string,
    regionName: regionName as string,
    startMs,
    endMs,
  };
}

const moves = (v: unknown) =>
  Array.isArray(v) ? v.map(parseMove).filter((m): m is MarketMove => m !== null) : undefined;

export function parseMine(v: unknown): Mine | null | undefined {
  if (v === null) return null;
  if (!isObject(v)) return undefined;
  const watch = strings(v.watch),
    carried = strings(v.carried),
    seenId = intOrNull(v.seenId),
    name = textOrNull(v.name);
  if (!watch || !carried || seenId === undefined || name === undefined) return undefined;
  let away: Mine['away'] = null;
  if (isObject(v.away)) {
    const entries = moves(v.away.entries);
    if (!entries || typeof v.away.more !== 'boolean') return undefined;
    away = { entries, more: v.away.more };
  }
  return { watch, carried, seenId, name, away };
}

/** The `GET /api/v1/markets/moves` body, or null when it does not match the documented shape. */
export function parseMovesAnswer(body: unknown): MovesAnswer | null {
  if (!isObject(body) || !isObject(body.limits) || !isInt(body.limits.watch) || !isInt(body.serverTimeMs)) return null;
  const list = moves(body.moves),
    mine = parseMine(body.mine);
  if (!list || mine === undefined) return null;
  return { moves: list, mine, watchLimit: body.limits.watch, serverTimeMs: body.serverTimeMs };
}

/** Why this captain hears of a move: goods in the hold first, then watched goods; never their own orders. */
export function reason(move: MarketMove, mine: Mine | null): Reason | null {
  if (!mine || move.commodity === null || (move.kind === 'order' && move.own)) return null;
  if (mine.carried.includes(move.commodity)) return 'carried';
  return mine.watch.includes(move.commodity) ? 'watched' : null;
}

/** Moves after `afterId` that concern this captain, newest first. */
export function notices(list: readonly MarketMove[], mine: Mine | null, afterId: number): MarketMove[] {
  return list.filter((m) => m.id > afterId && reason(m, mine) !== null).sort((a, b) => b.id - a.id);
}

export const newestId = (list: readonly MarketMove[]) => list.reduce((max, m) => Math.max(max, m.id), 0);

/** "−12%" or "+5%": whole percent, with a real minus sign; "−<1%" below half a percent. */
export function percent(bp: number) {
  const whole = Math.round(Math.abs(bp) / 100);
  return (bp < 0 ? '−' : '+') + (whole === 0 ? '<1' : whole) + '%';
}

// Goods named after a place keep their capital: "crates of Venetian glass", "sacks of grain".
const proper = /^(Venetian|Carrara|Morocco|Anatolian|Chios)\b/;
/** A good's name inside a sentence: "grain", "Venetian glass". */
function inSentence(id: string) {
  const name = goodsById.get(id)?.name ?? id;
  return proper.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1);
}
export function goodsPhrase(id: string, units: number) {
  const good = goodsById.get(id);
  if (!good) return units + ' × ' + id;
  return units + ' ' + (units === 1 ? good.unit : good.unitPlural) + ' of ' + inSentence(id);
}

export function goodsName(id: string | null) {
  return id === null ? 'goods' : (goodsById.get(id)?.name ?? id);
}

/** "Captain Rossi sold 600 sacks of grain at Venice: price −12%". */
export function describe(move: MarketMove) {
  if (move.kind === 'event' && move.event && move.commodity !== null) {
    // "Harvest failure · Sicily and Malta: grain prices +30% for about 2 days".
    const { label, regionName, startMs, endMs } = move.event;
    const price = move.moveBp === null ? '' : ' ' + percent(move.moveBp);
    return (
      label +
      ' · ' +
      regionName +
      ': ' +
      inSentence(move.commodity) +
      ' prices' +
      price +
      ' for ' +
      span(endMs - startMs)
    );
  }
  if (move.kind === 'event') {
    const where = move.portName ?? 'The Mediterranean';
    const price = move.moveBp === null ? '' : ': price ' + percent(move.moveBp);
    return where + ' · ' + goodsName(move.commodity) + price;
  }
  const who = move.own ? 'You' : move.captain === null ? 'A merchant' : 'Captain ' + move.captain;
  const verb = move.side === 'buy' ? 'bought' : 'sold';
  return (
    who +
    ' ' +
    verb +
    ' ' +
    goodsPhrase(move.commodity, move.units) +
    ' at ' +
    move.portName +
    ': price ' +
    percent(move.moveBp)
  );
}

export function reasonLabel(r: Reason | null) {
  return r === 'carried' ? 'In your hold' : r === 'watched' ? 'Watched' : '';
}

/** "just now", "12 min ago", "3 h ago", "2 days ago", against the server's clock. */
export function ago(atMs: number, nowMs: number) {
  const min = Math.max(0, Math.floor((nowMs - atMs) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min ago';
  const hours = Math.floor(min / 60);
  if (hours < 48) return hours + ' h ago';
  return Math.floor(hours / 24) + ' days ago';
}

/** The summary shown when the game opens, or '' when nothing moved in carried or watched goods. */
export function awaySummary(mine: Mine | null) {
  const entries = mine?.away?.entries ?? [];
  if (!entries.length) return '';
  const count = entries.length + (mine?.away?.more ? '+' : '');
  return (
    'While you were away: ' +
    count +
    ' market ' +
    (entries.length === 1 && !mine?.away?.more ? 'move' : 'moves') +
    ' in goods you carry or watch'
  );
}

/** Folded away in the demo build, which has no server (mode.ts). */
const api = import.meta.env.MODE === 'demo' ? '' : '/api/v1/markets/';
async function call(path: string, method: string, body?: unknown, fetchImpl: typeof fetch = fetch) {
  const res = await fetchImpl(api + path, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  // The online build's session store opens "sign in again" over the scene (src/account/online.ts).
  if (res.status === 401) window.dispatchEvent(new Event('aos:unauthorized'));
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = isObject(data) && isObject(data.error) ? data.error.message : undefined;
    throw Error(typeof message === 'string' ? message : 'Market moves unavailable.');
  }
  return data;
}

export async function fetchMoves(away: boolean, fetchImpl?: typeof fetch) {
  const answer = parseMovesAnswer(await call('moves' + (away ? '?away=1' : ''), 'GET', undefined, fetchImpl));
  if (!answer) throw Error('Market moves unavailable.');
  return answer;
}

export async function saveWatch(goods: readonly string[], fetchImpl?: typeof fetch) {
  const data = await call('watch', 'PUT', { goods }, fetchImpl);
  const mine = isObject(data) ? parseMine(data.mine) : undefined;
  if (!mine) throw Error('Could not save the goods you watch.');
  return mine;
}

export async function markSeen(throughId: number, fetchImpl?: typeof fetch) {
  if (throughId > 0) await call('moves/seen', 'POST', { throughId }, fetchImpl);
}
