import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialGraphics, recommendGraphics, saveGraphics } from './graphics';

describe('graphics startup', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 2060 (0x00001F15) Direct3D11)', 'high'],
    ['NVIDIA GeForce GTX 1660 Ti/PCIe/SSE2', 'high'],
    ['ANGLE (AMD, AMD Radeon(TM) RX 7800 XT, Vulkan)', 'high'],
    ['Apple M2 Pro', 'high'],
    ['Intel(R) Arc(TM) A770 Graphics', 'high'],
    ['Intel(R) UHD Graphics (0x00009BC4)', 'medium'],
    ['Apple GPU', 'medium'],
    ['WebKit WebGL', 'medium'],
    ['', 'medium'],
    ['Mali-G31', 'low'],
    ['Adreno (TM) 506', 'low'],
    ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))', 'low'],
    ['llvmpipe (LLVM 17.0.6, 256 bits)', 'low'],
  ])('recommends a preset for %s', (renderer, expected) => {
    expect(recommendGraphics(renderer)).toBe(expected);
  });

  it('lets a URL override the saved preference for one launch and allows returning to automatic', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: store.get.bind(store), setItem: store.set.bind(store) });
    expect(initialGraphics(null)).toBe('auto');
    saveGraphics('high');
    expect(initialGraphics('medium')).toBe('medium');
    expect(initialGraphics('auto')).toBe('auto');
    expect(initialGraphics('invalid')).toBe('high');
    expect(initialGraphics(null)).toBe('high');
    saveGraphics('auto');
    expect(initialGraphics(null)).toBe('auto');
  });

  it('handles blocked browser storage', () => {
    const blocked = () => {
      throw new Error('Storage disabled');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    expect(initialGraphics('low')).toBe('low');
    expect(initialGraphics(null)).toBe('auto');
    expect(() => saveGraphics('high')).not.toThrow();
  });
});
