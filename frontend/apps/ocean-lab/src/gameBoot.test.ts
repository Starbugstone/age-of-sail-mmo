import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootGame } from './gameBoot';
import { loadCaptainMenu, loadOnline, ONLINE } from './mode';

afterEach(() => vi.restoreAllMocks());

describe('bootGame', () => {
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
