import { describe, expect, it, vi } from 'vitest';
import {
  pinHeading,
  townNear,
  fullChart,
  layoutPins,
  noteLength,
  onlinePinBook,
  parsePins,
  pinLimit,
  pinScale,
  pinText,
  productPin,
  restoreProductPin,
  soloPinBook,
  soloPinsKey,
  tidyPin,
  toggleProductPin,
  toggleTownPin,
  townPin,
  withPin,
  type ChartPin,
} from './chartPins';
import { towns } from './directory';
import { memoryStore } from './soloStore';

const venice = towns.find((t) => t.name === 'Venice')!;
const id = (n: number) => n.toString(16).padStart(32, '0');
const pin = (n: number, rest: Partial<ChartPin> = {}): ChartPin => ({
  id: id(n),
  x: 1000 * n,
  z: 0,
  icon: 'pin',
  good: null,
  port: null,
  note: '',
  ...rest,
});
const at = { x: Math.round(venice.pos.x), z: Math.round(venice.pos.z) };
const cork = (n: number) => pin(n, { good: 'cork', port: venice.id, ...at });

describe('chart pins', () => {
  it('keeps a town pin on the town and a note to one short line', () => {
    expect(tidyPin({ ...cork(1), x: 5, z: 5 })).toEqual(cork(1));
    expect(tidyPin(pin(1, { x: 10.4, note: '  Shoals\n here‮ ' }))).toMatchObject({ x: 10, note: 'Shoals here' });
    expect(tidyPin(pin(1, { note: 'é'.repeat(noteLength + 5) }))!.note).toHaveLength(noteLength);
  });

  it.each([
    ['an unknown mark', { icon: 'skull' }],
    ['an unknown good', { good: 'gold-bars' }],
    ['an unknown town', { port: 'atlantis' }],
    ['a place off the chart', { x: 9e9 }],
    ['a malformed id', { id: 'abc' }],
  ])('refuses %s', (_, rest) => {
    expect(tidyPin(pin(1, rest))).toBeNull();
  });

  it('reads only pins from storage or the server', () => {
    const good = { id: id(1), x: 5, z: 6, icon: 'alert' };
    expect(parsePins([good, { ...good }, null, 'pin', { ...good, id: id(2), icon: 'skull' }, { id: id(3) }])).toEqual([
      { ...good, good: null, port: null, note: '' },
    ]);
    expect(parsePins({ pins: [] })).toEqual([]);
    expect(parsePins(Array.from({ length: pinLimit + 5 }, (_, n) => pin(n + 1)))).toHaveLength(pinLimit);
  });

  it('gives a town one pin per good', () => {
    const first = withPin([], cork(1))!;
    // Pinned again under another id (a second tab): the pin it already has changes.
    const again = withPin(first, { ...cork(2), note: 'Cheap in spring' })!;
    expect(again).toEqual([{ ...cork(1), note: 'Cheap in spring' }]);
    expect(productPin(again, venice.id, 'cork')?.id).toBe(id(1));
    expect(productPin(again, venice.id, 'wine')).toBeUndefined();
    // A plain mark changed to that good takes the other pin's place.
    const star = pin(3, { icon: 'star', port: venice.id, ...at });
    expect(withPin([...again, star], { ...star, good: 'cork' })).toEqual([{ ...star, good: 'cork' }]);
  });

  it('holds no more than the limit, and still changes the pins it has', () => {
    const full = Array.from({ length: 3 }, (_, n) => pin(n + 1));
    expect(withPin(full, pin(9), 3)).toBeNull();
    expect(withPin(full, pin(2, { icon: 'hazard' }), 3)?.[1]?.icon).toBe('hazard');
  });

  it('describes a pin in words', () => {
    expect(pinText({ ...cork(1), note: 'Cheap in spring' })).toBe('Cork at Venice · Cheap in spring');
    expect(pinText(pin(1, { icon: 'hazard' }))).toBe('Hazard');
  });
});

describe('pin headings', () => {
  const venice = towns.find((t) => t.name === 'Venice')!;
  const pin = { id: 'p', x: venice.pos.x + 30, z: venice.pos.z, icon: 'pin', note: '' } as ChartPin;
  it('leads with the captain’s own note, then the place it stands by', () => {
    expect(pinHeading({ ...pin, note: 'Sell glass here' })).toBe('Sell glass here');
    expect(pinHeading(pin)).toBe('Near Venice');
    expect(pinHeading({ ...pin, icon: 'hazard' })).toBe('Hazard near Venice');
    expect(pinHeading({ ...pin, port: venice.id })).toContain('Venice');
  });
  it('finds the closest town', () => expect(townNear(venice.pos)?.id).toBe(venice.id));
});

describe('solo pin book', () => {
  it('keeps pins in the voyage store across a reload', async () => {
    const store = memoryStore();
    const book = soloPinBook(store);
    expect(await book.put(pin(1, { note: 'Reef' }))).toBe(true);
    expect(await book.put(cork(2))).toBe(true);
    expect(soloPinBook(store).pins.value.map((p) => p.id)).toEqual([id(1), id(2)]);
    expect(await book.remove(id(1))).toBe(true);
    expect(soloPinBook(store).pins.value.map((p) => p.id)).toEqual([id(2)]);
  });

  it('refuses a pin past the limit and says why', async () => {
    const store = memoryStore();
    store.setItem(soloPinsKey, JSON.stringify(Array.from({ length: pinLimit }, (_, n) => pin(n + 1))));
    const book = soloPinBook(store);
    expect(await book.put(pin(999))).toBe(false);
    expect(book.error.value).toBe(fullChart(pinLimit));
    expect(book.pins.value).toHaveLength(pinLimit);
    expect(await book.remove(id(1))).toBe(true);
    expect(book.error.value).toBe('');
  });

  it('starts an empty chart from an unreadable save', () => {
    const store = memoryStore();
    store.setItem(soloPinsKey, '{not json');
    expect(soloPinBook(store).pins.value).toEqual([]);
  });
});

describe('a market’s pin button', () => {
  const wine = { id: 'wine', name: 'Wine' };

  it('pins the good on the town, then removes that pin on the next press', async () => {
    const book = soloPinBook(memoryStore());
    const made = await toggleProductPin(book, venice, wine);
    expect(made.text).toBe('Pinned Wine at Venice.');
    expect(made.pinned).toMatchObject({ good: 'wine', port: venice.id, note: '', ...at });
    expect(book.pins.value).toHaveLength(1);
    const gone = await toggleProductPin(book, venice, wine);
    expect(gone.text).toBe('Unpinned Wine at Venice.');
    expect(gone.removed?.id).toBe(made.pinned?.id);
    expect(book.pins.value).toHaveLength(0);
  });

  it('puts a removed pin back with the note the captain wrote', async () => {
    const book = soloPinBook(memoryStore());
    const { pinned } = await toggleProductPin(book, venice, wine);
    await book.put({ ...pinned!, note: 'Cheap after harvest' });
    const { removed } = await toggleProductPin(book, venice, wine);
    expect(removed?.note).toBe('Cheap after harvest');
    const back = await restoreProductPin(book, removed!);
    expect(back.text).toBe('Pinned again: Wine at Venice · Cheap after harvest.');
    expect(productPin(book.pins.value, venice.id, 'wine')?.note).toBe('Cheap after harvest');
  });

  it('says why when the chart is full, and offers nothing to undo or show', async () => {
    const store = memoryStore();
    store.setItem(soloPinsKey, JSON.stringify(Array.from({ length: pinLimit }, (_, n) => pin(n + 1))));
    const book = soloPinBook(store);
    expect(await toggleProductPin(book, venice, wine)).toEqual({ text: fullChart(pinLimit) });
  });
});

describe('the pin button beside a town’s name', () => {
  it('pins the town once and removes that pin on the next press', async () => {
    const book = soloPinBook(memoryStore());
    const made = await toggleTownPin(book, venice);
    expect(made.text).toBe('Pinned Venice.');
    expect(pinText(made.pinned!)).toBe('Venice');
    expect(townPin(book.pins.value, venice.id)?.id).toBe(made.pinned!.id);
    expect((await toggleTownPin(book, venice)).text).toBe('Unpinned Venice.');
    expect(book.pins.value).toEqual([]);
  });

  it('leaves the pins of goods at that town alone', async () => {
    const book = soloPinBook(memoryStore());
    await toggleProductPin(book, venice, { id: 'wine', name: 'Wine' });
    await toggleTownPin(book, venice);
    await toggleTownPin(book, venice);
    expect(book.pins.value.map((p) => p.good)).toEqual(['wine']);
  });
});

describe('online pin book', () => {
  /** A server keeping pins as the API does: every answer is the whole list. */
  function server(start: ChartPin[] = []) {
    let pins = start;
    const calls: string[] = [];
    let fail: { status: number; message: string } | undefined;
    const send = vi.fn<typeof fetch>(async (input, init) => {
      const path = input as string;
      const method = init?.method ?? 'GET';
      calls.push(method + ' ' + path);
      if (fail && method !== 'GET')
        return new Response(JSON.stringify({ error: { code: 'pin_limit', message: fail.message } }), {
          status: fail.status,
        });
      const key = path.split('/pins/')[1];
      if (method === 'PUT') pins = withPin(pins, { ...(JSON.parse(init?.body as string) as ChartPin), id: key! })!;
      if (method === 'DELETE') pins = pins.filter((p) => p.id !== key);
      return new Response(JSON.stringify({ pins, limit: 100 }));
    });
    return {
      send,
      calls,
      refuse: (status: number, message: string) => (fail = { status, message }),
      pins: () => pins,
    };
  }
  const settled = () => new Promise((resolve) => setTimeout(resolve));
  const path = '/api/v1/captain/pins';

  it('reads the captain’s pins, then sends each change in order', async () => {
    const api = server([pin(1)]);
    const book = onlinePinBook(api.send);
    await settled();
    expect(book.pins.value).toEqual([pin(1)]);

    const first = book.put(cork(2));
    const second = book.remove(id(1));
    // Both changes show before the server answers.
    expect(book.pins.value.map((p) => p.id)).toEqual([id(2)]);
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(api.calls).toEqual([`GET ${path}`, `PUT ${path}/${id(2)}`, `DELETE ${path}/${id(1)}`]);
    expect(api.pins().map((p) => p.id)).toEqual([id(2)]);
    expect(book.pins.value).toEqual(api.pins());
    expect(JSON.parse(api.send.mock.calls[1]?.[1]?.body as string)).not.toHaveProperty('id');
    expect(api.send.mock.calls[2]?.[1]?.body).toBe('{}');
  });

  it('pins a good twice at a town under the id the server knows', async () => {
    const api = server([cork(1)]);
    const book = onlinePinBook(api.send);
    await settled();
    expect(await book.put({ ...cork(7), note: 'Again' })).toBe(true);
    expect(api.calls.at(-1)).toBe(`PUT ${path}/${id(1)}`);
    expect(book.pins.value).toEqual([{ ...cork(1), note: 'Again' }]);
  });

  it('undoes a refused change and says why', async () => {
    const api = server([pin(1)]);
    const book = onlinePinBook(api.send);
    await settled();
    api.refuse(409, 'The chart holds 100 pins. Remove one to add another.');
    const sent = book.put(pin(2));
    expect(book.pins.value).toHaveLength(2);
    expect(await sent).toBe(false);
    expect(book.error.value).toBe('The chart holds 100 pins. Remove one to add another.');
    expect(book.pins.value).toEqual([pin(1)]);
  });

  it('opens an empty chart when the server cannot be reached', async () => {
    const book = onlinePinBook(vi.fn<typeof fetch>(async () => Promise.reject(new TypeError('offline'))));
    await settled();
    expect(book.pins.value).toEqual([]);
    expect(await book.put(pin(1))).toBe(false);
    expect(book.error.value).toBe('Could not reach the chart room. Try again.');
  });
});

describe('pin layout', () => {
  const project = (p: { x: number; z: number }) => ({ x: p.x / 100, y: 300 - p.z / 100 });
  const far = 1_000_000;
  const close = 20_000;

  it('draws pins larger as the chart zooms in', () => {
    expect([pinScale(4_000_000).size, pinScale(300_000).size, pinScale(20_000).size]).toEqual([20, 26, 32]);
    expect(pinScale(20_000)).toMatchObject({ merge: 0, close: true });
  });

  it('gives a town one mark for all its pins', () => {
    const marks = layoutPins([cork(1), { ...cork(2), good: 'wine' }], () => ({ x: 100, y: 100 }), 800, 600, close);
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ port: venice.id, cluster: false });
    expect(marks[0]?.pins.map((p) => p.good)).toEqual(['cork', 'wine']);
  });

  it('clusters marks too near to tell apart, except at close range', () => {
    const pins = [pin(1), pin(2), pin(3), pin(30)];
    const marks = layoutPins(pins, project, 800, 600, far);
    expect(marks.map((m) => [m.cluster, m.pins.length])).toEqual([
      [true, 3],
      [false, 1],
    ]);
    expect(marks[0]?.at).toEqual({ x: 2000, z: 0 });
    // The cluster holding the selected pin is marked, so the chart can ring it.
    expect(layoutPins(pins, project, 800, 600, far, id(2)).map((m) => m.selected)).toEqual([true, false]);
    expect(layoutPins(pins, project, 800, 600, far, id(30)).map((m) => m.selected)).toEqual([false, true]);
    expect(layoutPins(pins, project, 800, 600, close).every((m) => !m.cluster)).toBe(true);
  });

  it('leaves out pins beyond the canvas', () => {
    expect(layoutPins([pin(1), pin(500)], project, 800, 600, close).map((m) => m.key)).toEqual([id(1)]);
  });
});
