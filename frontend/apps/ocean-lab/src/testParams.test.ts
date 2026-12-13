import { describe, expect, it } from 'vitest';
import { parseLabParams, requireNumber, requireOneOf, SEA_STATES } from './testParams';

const parse = (q: string) => parseLabParams(new URLSearchParams(q));

describe('lab URL parameters', () => {
  it('accepts a reproducible regional day or fixed fixtures and rejects malformed seeds', () => {
    expect(parse('events=fixture').params.events).toBe('fixture');
    expect(parse('events=0-4294967295').params.events).toEqual({ utcDay: 0, seed: 4294967295 });
    for (const input of ['-2-3', '0-', '1-2-3', '2.3-3', '4294967296-3', '3-4294967296', '']) {
      const { params, warnings } = parse('events=' + input);
      expect(params.events).toBeUndefined();
      expect(warnings).toHaveLength(1);
    }
  });
  it('parses a full deterministic start', () => {
    const { params, warnings } = parse(
      'quality=low&zoom=0.4&orbit=-20&hour=18.5&sea=rough&windFrom=315&windKn=13&x=-200&z=-1500&heading=240' +
        '&sails=full&load=0.25&reducedMotion=1&t=42&paused=1&chart=0&diag=true&hud=0',
    );
    expect(warnings).toEqual([]);
    expect(params).toEqual({
      quality: 'low',
      zoom: 0.4,
      orbitDeg: -20,
      hour: 18.5,
      sea: 'rough',
      windFromDeg: 315,
      windKn: 13,
      shipX: -200,
      shipZ: -1500,
      headingDeg: 240,
      sails: 'full',
      load: 0.25,
      reducedMotion: true,
      timeSec: 42,
      paused: true,
      chart: false,
      diagnostics: true,
      hud: false,
    });
  });

  it('ignores invalid values and unknown keys with a warning', () => {
    const { params, warnings } = parse('quality=ultra&zoom=abc&sea=&paused=maybe&cheat=1&x=');
    expect(params).toEqual({});
    expect(warnings).toHaveLength(6);
    expect(warnings.join('\n')).toMatch(/unknown parameter "cheat"/);
  });

  it('clamps out-of-range numbers with a warning', () => {
    const { params, warnings } = parse('zoom=3&hour=-1&windKn=500&x=1e9&t=Infinity');
    expect(params.zoom).toBe(1);
    expect(params.hour).toBe(0);
    expect(params.windKn).toBe(50);
    expect(params.shipX).toBe(100_000);
    expect(params.timeSec).toBeUndefined(); // Infinity is not finite: ignored
    expect(warnings).toHaveLength(5);
  });
});

describe('control validators', () => {
  it('reject wrong types and out-of-range values', () => {
    expect(requireNumber('zoom', 0.5, 'zoom')).toBe(0.5);
    expect(() => requireNumber('zoom', '0.5', 'zoom')).toThrow(TypeError);
    expect(() => requireNumber('zoom', Number.NaN, 'zoom')).toThrow(TypeError);
    expect(() => requireNumber('zoom', 1.5, 'zoom')).toThrow(RangeError);
    expect(requireOneOf('sea', 'storm', SEA_STATES)).toBe('storm');
    expect(() => requireOneOf('sea', 'hurricane', SEA_STATES)).toThrow(TypeError);
  });
});
