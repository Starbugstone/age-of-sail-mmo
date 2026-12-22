import { shallowRef, type InjectionKey, type ShallowRef } from 'vue';
import type { Vec2 } from '@aos/contracts';
import definition from '@shared/data/world/chart-pins.json';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { towns } from './directory';
import { goodsById } from './markets';
import type { SoloStore } from './soloStore';

/**
 * A captain's own pins on the world chart (docs/chart-pins.md): a place, a mark or a good's icon,
 * and a short note. Pins are private notes, never game state. A signed-in captain's pins live on
 * the server; a solo or guest voyage keeps them where it keeps its purse (soloStore.ts).
 */
export interface ChartPin {
  /** 32 hexadecimal characters chosen by the game, so a repeated request is the same pin. */
  readonly id: string;
  /** World metres, +x east and +z north. A town's pin sits on the town. */
  readonly x: number;
  readonly z: number;
  /** A glyph id from shared/data/world/chart-pins.json. */
  readonly icon: string;
  /** The good whose icon the pin shows instead of its glyph. */
  readonly good: string | null;
  /** The town the pin belongs to. */
  readonly port: string | null;
  readonly note: string;
}

export const glyphs: readonly { readonly id: string; readonly label: string }[] = definition.glyphs;
export const pinLimit = definition.limit;
export const noteLength = definition.noteLength;
export const defaultGlyph = glyphs[0]!.id;
const glyphLabels = new Map(glyphs.map((g) => [g.id, g.label]));
const townsById = new Map(towns.map((t) => [t.id, t]));
const { bounds } = manifest;

export function newPinId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** One line: control characters and runs of spaces become one space, cut to the note length. */
export function tidyNote(note: string) {
  return Array.from(note.replace(/[\p{C}\s]+/gu, ' ').trim())
    .slice(0, noteLength)
    .join('');
}

/** The pin as both stores keep it, or null when it names an unknown mark, good or town or lies off the chart. */
export function tidyPin(pin: ChartPin): ChartPin | null {
  if (!/^[a-f0-9]{32}$/.test(pin.id) || !glyphLabels.has(pin.icon)) return null;
  if (pin.good !== null && !goodsById.has(pin.good)) return null;
  const town = pin.port === null ? undefined : townsById.get(pin.port);
  if (pin.port !== null && !town) return null;
  const x = Math.round(town ? town.pos.x : pin.x);
  const z = Math.round(town ? town.pos.z : pin.z);
  if (!(x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ)) return null;
  return { id: pin.id, x, z, icon: pin.icon, good: pin.good, port: pin.port, note: tidyNote(pin.note) };
}

/** Pins from the server or from storage: anything that is not a pin is left out. */
export function parsePins(value: unknown): ChartPin[] {
  if (!Array.isArray(value)) return [];
  const pins: ChartPin[] = [];
  for (const entry of value as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, x, z, icon, good = null, port = null, note = '' } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || typeof x !== 'number' || typeof z !== 'number' || typeof icon !== 'string') continue;
    if ((good !== null && typeof good !== 'string') || (port !== null && typeof port !== 'string')) continue;
    if (typeof note !== 'string' || pins.some((p) => p.id === id)) continue;
    const pin = tidyPin({ id, x, z, icon, good, port, note });
    if (pin && pins.length < pinLimit) pins.push(pin);
  }
  return pins;
}

/** The pin showing `good` at the town `port`: a town carries one pin per good. */
export function productPin(pins: readonly ChartPin[], port: string, good: string) {
  return pins.find((p) => p.port === port && p.good === good);
}

/** The town's own pin: a mark on the place itself, not on a good traded there. */
export function townPin(pins: readonly ChartPin[], port: string) {
  return pins.find((p) => p.port === port && p.good === null);
}

/**
 * The list after setting `pin`: it replaces the pin with its id, else the pin of the same good at
 * the same town, else it is added. Null when the chart is full. The server applies the same rule
 * (App\Chart\ChartPins::put).
 */
export function withPin(pins: readonly ChartPin[], pin: ChartPin, limit = pinLimit): ChartPin[] | null {
  const sameGood = (p: ChartPin) =>
    pin.port !== null && pin.good !== null && p.port === pin.port && p.good === pin.good;
  let at = pins.findIndex((p) => p.id === pin.id);
  if (at < 0) at = pins.findIndex(sameGood);
  if (at < 0) return pins.length >= limit ? null : [...pins, pin];
  const id = pins[at]!.id;
  // A pin changed to a good the town already shows takes the other pin's place.
  return pins.filter((p, i) => i === at || !sameGood(p)).map((p) => (p.id === id ? { ...pin, id } : p));
}

export const glyphLabel = (id: string) => glyphLabels.get(id) ?? id;
/** What the pin shows, in a word: the good's name or the mark's label. */
export const pinKind = (pin: ChartPin) =>
  pin.good ? (goodsById.get(pin.good)?.name ?? pin.good) : glyphLabel(pin.icon);
export const pinTown = (pin: ChartPin) => (pin.port ? townsById.get(pin.port) : undefined);
/** A plain pin on a town is that town; a hazard or a good there says so. */
export function pinTitle(pin: ChartPin) {
  const town = pinTown(pin);
  return town && !pin.good && pin.icon === defaultGlyph ? town.name : pinKind(pin) + (town ? ' at ' + town.name : '');
}
/** "Cork at Cadaqués · Cheap in spring", "Hazard · Shoals": text for labels and screen readers. */
export function pinText(pin: ChartPin) {
  return pinTitle(pin) + (pin.note ? ' · ' + pin.note : '');
}

/** The line that tells one pin from another in a list: the captain's note, else what and where. */
export function pinHeading(pin: ChartPin) {
  if (pin.note) return pin.note;
  if (pin.port) return pinTitle(pin);
  const near = townNear(pin)?.name;
  const kind = pin.good || pin.icon !== defaultGlyph ? pinKind(pin) + ' near ' : 'Near ';
  return near ? kind + near : pinKind(pin);
}

/** The town closest to a point on the chart. */
export function townNear(at: Vec2) {
  let best: (typeof towns)[number] | undefined,
    least = Infinity;
  for (const town of towns) {
    const metres = Math.hypot(town.pos.x - at.x, town.pos.z - at.z);
    if (metres < least) {
      least = metres;
      best = town;
    }
  }
  return best;
}

export const fullChart = (limit: number) => `The chart holds ${limit} pins. Remove one to add another.`;

export interface PinBook {
  readonly pins: Readonly<ShallowRef<readonly ChartPin[]>>;
  readonly limit: number;
  /** Why the last change failed; empty once a change goes through. */
  readonly error: Readonly<ShallowRef<string>>;
  /** Adds the pin or changes the one it names. False when refused; `error` says why. */
  put(pin: ChartPin): Promise<boolean>;
  remove(id: string): Promise<boolean>;
}
export const pinBookKey: InjectionKey<PinBook> = Symbol('chart pins');

/** What a press on a market's pin button did, for the market's status line. */
export interface PinNotice {
  readonly text: string;
  /** The pin the press made: the market offers to show its town on the chart. */
  readonly pinned?: ChartPin;
  /** The pin the press removed, note included: the market offers to put it back. */
  readonly removed?: ChartPin;
}

/** One press beside a town's name: pins the town, or removes the town's own pin. */
export const toggleTownPin = (
  book: PinBook,
  town: { readonly id: string; readonly name: string; readonly pos: Vec2 },
) => togglePin(book, town, null);

/**
 * One press in a market: pins the good on the town, or removes the pin that is already there.
 * The answer says what happened, or why nothing did.
 */
export const toggleProductPin = (
  book: PinBook,
  town: { readonly id: string; readonly name: string; readonly pos: Vec2 },
  good: { readonly id: string; readonly name: string },
) => togglePin(book, town, good);

async function togglePin(
  book: PinBook,
  town: { readonly id: string; readonly name: string; readonly pos: Vec2 },
  good: { readonly id: string; readonly name: string } | null,
): Promise<PinNotice> {
  const had = good ? productPin(book.pins.value, town.id, good.id) : townPin(book.pins.value, town.id);
  const pin: ChartPin = had ?? {
    id: newPinId(),
    x: town.pos.x,
    z: town.pos.z,
    icon: defaultGlyph,
    good: good?.id ?? null,
    port: town.id,
    note: '',
  };
  if (!(had ? await book.remove(pin.id) : await book.put(pin))) return { text: book.error.value };
  const text = `${had ? 'Unpinned' : 'Pinned'} ${good ? good.name + ' at ' : ''}${town.name}.`;
  return had ? { text, removed: pin } : { text, pinned: pin };
}

/** Puts back a pin a market press removed. */
export async function restoreProductPin(book: PinBook, pin: ChartPin): Promise<PinNotice> {
  if (!(await book.put(pin))) return { text: book.error.value };
  return { text: `Pinned again: ${pinText(pin)}.`, pinned: pin };
}

export const soloPinsKey = 'maestrale.mediterranean.pins.v1';

/** Pins of a solo or guest voyage, kept beside its purse and hold. */
export function soloPinBook(store: SoloStore): PinBook {
  let saved: unknown = null;
  try {
    saved = JSON.parse(store.getItem(soloPinsKey) ?? 'null');
  } catch {
    // An unreadable save starts an empty chart.
  }
  const pins = shallowRef<readonly ChartPin[]>(parsePins(saved));
  const error = shallowRef('');
  function keep(next: readonly ChartPin[]) {
    pins.value = next;
    error.value = '';
    try {
      store.setItem(soloPinsKey, JSON.stringify(next));
    } catch {
      error.value = 'This browser could not save the pin. It stays until the page closes.';
    }
    return true;
  }
  return {
    pins,
    limit: pinLimit,
    error,
    put(pin) {
      const tidy = tidyPin(pin);
      const next = tidy && withPin(pins.value, tidy);
      if (next) return Promise.resolve(keep(next));
      error.value = tidy ? fullChart(pinLimit) : 'That pin cannot go on the chart.';
      return Promise.resolve(false);
    },
    remove: (id) => Promise.resolve(keep(pins.value.filter((p) => p.id !== id))),
  };
}

/** The server answered and refused: its message is written for the player. */
class PinRefused extends Error {}
const unreachable = 'Could not reach the chart room. Try again.';

// The demo bundle carries no API path (pages.yml checks it): Vite folds this test.
const api = import.meta.env.MODE === 'demo' ? '' : '/api/v1/captain/pins';

/**
 * Pins of the tab's captain on the server (docs/api.md#chart-pins). A change shows at once and is
 * sent in order; every answer carries the whole list, which replaces the local one when no other
 * change is waiting. A refused or lost change is undone by reading the list again.
 */
export function onlinePinBook(send: typeof fetch = (input, init) => fetch(input, init)): PinBook {
  const pins = shallowRef<readonly ChartPin[]>([]);
  const error = shallowRef('');
  let limit = pinLimit;
  let waiting = 0;
  let queue: Promise<unknown> = Promise.resolve();

  async function request(method: 'GET' | 'PUT' | 'DELETE', id = '', body?: Omit<ChartPin, 'id'>) {
    const response = await send(api + (id && '/' + id), {
      method,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      cache: 'no-store',
      // The API takes state-changing requests as JSON only, so a DELETE sends an empty object.
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 401) window.dispatchEvent(new Event('aos:unauthorized'));
    const answer = (await response.json().catch(() => null)) as {
      pins?: unknown;
      limit?: unknown;
      error?: { message?: unknown };
    } | null;
    if (!response.ok || !answer || !Array.isArray(answer.pins)) {
      const message = answer?.error?.message;
      throw typeof message === 'string' && response.status < 500 ? new PinRefused(message) : Error(unreachable);
    }
    if (typeof answer.limit === 'number') limit = answer.limit;
    return parsePins(answer.pins);
  }

  function change(next: readonly ChartPin[], method: 'PUT' | 'DELETE', id: string, body?: Omit<ChartPin, 'id'>) {
    pins.value = next;
    waiting++;
    const sent = queue.then(async () => {
      try {
        const answer = await request(method, id, body);
        if (--waiting === 0) pins.value = answer;
        error.value = '';
        return true;
      } catch (e) {
        // A timeout or a dropped connection has only the browser's own wording.
        error.value = e instanceof PinRefused ? e.message : unreachable;
        if (--waiting === 0) pins.value = await request('GET').catch(() => pins.value);
        return false;
      }
    });
    queue = sent;
    return sent;
  }

  queue = request('GET').then(
    (answer) => {
      if (waiting === 0) pins.value = answer;
    },
    // The chart opens without pins; the next change or reload reads them again.
    () => undefined,
  );

  return {
    pins,
    get limit() {
      return limit;
    },
    error,
    put(pin) {
      const tidy = tidyPin(pin);
      const next = tidy && withPin(pins.value, tidy, limit);
      if (!tidy || !next) {
        error.value = tidy ? fullChart(limit) : 'That pin cannot go on the chart.';
        return Promise.resolve(false);
      }
      // A good already pinned at the town keeps the id the server knows it by.
      const { id, ...body } =
        next.find((p) => p.id === tidy.id) ?? productPin(next, tidy.port ?? '', tidy.good ?? '') ?? tidy;
      return change(next, 'PUT', id, body);
    },
    remove: (id) =>
      change(
        pins.value.filter((p) => p.id !== id),
        'DELETE',
        id,
      ),
  };
}

/** How big a pin is drawn and how near two must be to share one mark, by the chart's span. */
export function pinScale(spanM: number) {
  if (spanM > 800_000) return { size: 20, merge: 34, close: false };
  if (spanM > 60_000) return { size: 26, merge: 22, close: false };
  return { size: 32, merge: 0, close: true };
}

/**
 * One mark on the chart: a single pin, the pins of one town (`port`), or a cluster of marks too
 * close to tell apart at this scale (`cluster`).
 */
export interface PinMark {
  readonly key: string;
  /** Canvas position of the place, in CSS pixels. */
  readonly x: number;
  readonly y: number;
  /** The place in world metres: the centre of the cluster's pins. */
  readonly at: Vec2;
  readonly pins: readonly ChartPin[];
  readonly port: string | null;
  readonly cluster: boolean;
  /** Holds the selected pin. */
  readonly selected: boolean;
}

/**
 * Marks for the pins inside the canvas. Pins of one town share a mark; marks nearer than
 * the scale's merge distance join into a cluster.
 */
export function layoutPins(
  pins: readonly ChartPin[],
  project: (p: Vec2) => { x: number; y: number },
  width: number,
  height: number,
  spanM: number,
  selectedId?: string,
): PinMark[] {
  const { merge } = pinScale(spanM);
  const groups = new Map<string, ChartPin[]>();
  for (const pin of pins) {
    const key = pin.port ?? pin.id;
    const group = groups.get(key);
    if (group) group.push(pin);
    else groups.set(key, [pin]);
  }
  const margin = 40;
  const marks: PinMark[] = [];
  for (const [key, group] of groups) {
    const first = group[0]!;
    const { x, y } = project(first);
    if (x < -margin || y < -margin || x > width + margin || y > height + margin) continue;
    const selected = group.some((p) => p.id === selectedId);
    const near = marks.findIndex((m) => Math.hypot(m.x - x, m.y - y) < merge);
    if (near < 0) {
      marks.push({
        key,
        x,
        y,
        at: { x: first.x, z: first.z },
        pins: group,
        port: first.port,
        cluster: false,
        selected,
      });
      continue;
    }
    // The cluster stays where its first mark is, so it does not jump as pins join it.
    const mark = marks[near]!;
    const all = [...mark.pins, ...group];
    marks[near] = {
      ...mark,
      pins: all,
      port: null,
      cluster: true,
      selected: mark.selected || selected,
      at: {
        x: all.reduce((sum, p) => sum + p.x, 0) / all.length,
        z: all.reduce((sum, p) => sum + p.z, 0) / all.length,
      },
    };
  }
  return marks;
}
