import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootGame, practiceKind } from './gameBoot';
import { loadCaptainMenu, loadOnline, ONLINE } from './mode';

afterEach(() => vi.restoreAllMocks());

describe('bootGame', () => {
  it('only selects a local scene for a recognised practice link', () => {
    expect(practiceKind('?practice=guns&pos=0,0')).toBe('guns');
    expect(practiceKind('?practice=kraken')).toBe('kraken');
    expect(practiceKind('?practice=sighting')).toBe('sighting');
    expect(practiceKind('?practice=online')).toBeNull();
    expect(practiceKind('?captain=1')).toBeNull();
  });
  it('runs Vitest as the demo build, with no online code to load', () => {
    expect(ONLINE).toBe(false);
    expect(loadOnline).toBeNull();
    expect(loadCaptainMenu).toBeNull();
  });

  it('starts the demo without loading online code or touching the network', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const start = vi.fn();
    await bootGame(start, null);
    expect(start).toHaveBeenCalledExactlyOnceWith(null);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('hands the online build to its front door instead of starting the world', async () => {
    const start = vi.fn();
    const startOnline = vi.fn();
    await bootGame(start, async () => ({ startOnline }));
    expect(startOnline).toHaveBeenCalledExactlyOnceWith(start);
    expect(start).not.toHaveBeenCalled();
  });
});
