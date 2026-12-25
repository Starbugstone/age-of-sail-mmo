import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import {
  createCrisisNews,
  createDiscoveries,
  createLandfall,
  createRibbons,
  portAnnouncement,
  reckoning,
} from './announcements';
import { crewWatch } from './crewWatch';
import { memoryStore } from './soloStore';
import mottos from './townMottos.json';

const venice = { id: 'gn-3164603', name: 'Venice' };

describe('announcements', () => {
  beforeEach(() => void vi.stubGlobal('document', { hidden: false }));
  afterEach(() => void vi.unstubAllGlobals());
  it('names only towns of the atlas', () => {
    const towns = new Set(atlas.towns.map((t) => t.id));
    expect(Object.keys(mottos).filter((id) => !towns.has(id))).toEqual([]);
  });

  it('announces a town once until the ship has left its waters', () => {
    const landfall = createLandfall();
    expect(landfall(venice, 3000, 'Adriatic Sea')).toBeUndefined();
    expect(landfall(venice, 1200, 'Adriatic Sea')).toMatchObject({ title: 'Venice', detail: 'La Serenissima' });
    expect(landfall(venice, 2500, 'Adriatic Sea')).toBeUndefined();
    expect(landfall(venice, 900, 'Adriatic Sea')).toBeUndefined();
    expect(landfall(venice, 4500, 'Adriatic Sea')).toBeUndefined();
    expect(landfall(venice, 1400, 'Adriatic Sea')?.title).toBe('Venice');
  });

  it('falls back to the sea for a town without a byname', () => {
    expect(portAnnouncement({ id: 'x', name: 'Burano' }, 'Adriatic Sea').detail).toBe('On the Adriatic Sea');
  });

  it('tells a first sighting, not the log the voyage began with', () => {
    const discover = createDiscoveries();
    const dolphin = { speciesId: 'dolphin', name: 'Striped dolphin', sea: 'Ionian Sea' };
    const turtle = { speciesId: 'turtle', name: 'Loggerhead turtle', sea: 'Ionian Sea' };
    expect(discover([dolphin])).toBeUndefined();
    expect(discover([turtle, dolphin])).toEqual({
      kind: 'discovery',
      title: 'Loggerhead turtle',
      detail: 'First sighting · Ionian Sea',
    });
    expect(discover([turtle, dolphin])).toBeUndefined();
  });

  it('tells each stage of a town crisis once, also after the page is loaded again', () => {
    const store = memoryStore();
    const isNews = createCrisisNews(store);
    isNews({ id: 4, stage: 'warning' })!();
    expect(isNews({ id: 4, stage: 'warning' })).toBeUndefined();
    const reloaded = createCrisisNews(store);
    expect(reloaded({ id: 4, stage: 'warning' })).toBeUndefined();
    expect(reloaded({ id: 4, stage: 'peak' })).toBeDefined();
  });

  it('tells the news again when the note of it is damaged', () => {
    for (const note of ['', '{"id":', 'null', '4', '4/', '[]']) {
      const store = memoryStore();
      store.setItem('maestrale.solo.crisis-told.v1', note);
      expect(createCrisisNews(store)({ id: 4, stage: 'warning' }), note).toBeDefined();
    }
  });

  it('keeps news of a town in trouble until the sea can be seen, and counts it as told only then', () => {
    vi.useFakeTimers();
    const store = memoryStore();
    const shown: (string | undefined)[] = [];
    let covered = true;
    const ribbons = createRibbons(
      (news) => shown.push(news?.title),
      () => covered,
    );
    const crisis = () => ({
      kind: 'crisis' as const,
      title: 'Toulon',
      detail: '',
      seen: createCrisisNews(store)({ id: 4, stage: 'warning' })!,
    });
    ribbons.announce(crisis());
    ribbons.announce(crisis());
    ribbons.announce({ kind: 'silver', title: '+1 silver', detail: '' });
    vi.advanceTimersByTime(60_000);
    expect(shown.filter(Boolean)).toEqual(['+1 silver']);
    expect(createCrisisNews(store)({ id: 4, stage: 'warning' })).toBeDefined();
    covered = false;
    vi.advanceTimersByTime(60_000);
    expect(shown.filter(Boolean)).toEqual(['+1 silver', 'Toulon']);
    expect(createCrisisNews(store)({ id: 4, stage: 'warning' })).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('keeps that news while the page is in the background', ({ onTestFinished }) => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const page = { hidden: true };
    vi.stubGlobal('document', page);
    const show = vi.fn();
    const seen = vi.fn();
    createRibbons(show, () => false).announce({ kind: 'crisis', title: 'Toulon', detail: '', seen });
    vi.advanceTimersByTime(60_000);
    expect(seen).not.toHaveBeenCalled();
    page.hidden = false;
    vi.advanceTimersByTime(1000);
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Toulon' }));
    expect(seen).toHaveBeenCalledOnce();
  });

  it('reckons a call in port with a sign and a word', () => {
    expect(reckoning('Venice', 30000, 34210)).toMatchObject({ title: '+42.10 silver', detail: 'Earned at Venice' });
    expect(reckoning('Venice', 30000, 29000)).toMatchObject({ title: '−10.00 silver', detail: 'Spent at Venice' });
    expect(reckoning('Venice', 30000, 30000)).toBeUndefined();
    expect(reckoning('Venice', undefined, 30000)).toBeUndefined();
  });
});

it('says what the crew is doing', () => {
  const ship = { weighing: false, rowing: false, netsOut: false, anchored: false, sails: 'full', speed: 6 } as const;
  expect(crewWatch(ship, false)).toBe('Tending sail');
  expect(crewWatch({ ...ship, sails: 'furled', speed: 0 }, false)).toBe('Standing by');
  expect(crewWatch({ ...ship, rowing: true }, false)).toBe('At the oars');
  expect(crewWatch({ ...ship, weighing: true, anchored: true }, false)).toBe('At the windlass');
  expect(crewWatch(ship, true)).toBe('Alongside');
});
