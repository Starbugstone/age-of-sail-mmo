import { describe, expect, it, vi } from 'vitest';
import { currentTack } from './navigationPresentation';
import { createLabState } from './state';
import { windCues, type WindCues } from './windCues';

const initial: WindCues = { gale: false, galeMode: 'cosmetic', irons: false, luffing: false };

it('only restores wind lines after an explicit opt-in', () => {
  const mode = (reducedMotion = false) => createLabState({ reducedMotion }).windAssist;
  const getItem = vi.fn<Storage['getItem']>().mockReturnValue(null);
  vi.stubGlobal('localStorage', { getItem });
  try {
    expect(mode()).toBe('off');
    expect(getItem).toHaveBeenCalledWith('aos.windLinesDismissed');
    getItem.mockReturnValue('1');
    expect(mode(true)).toBe('off');
    getItem.mockReturnValue('0');
    expect(mode()).toBe('animated');
    expect(mode(true)).toBe('static');
    getItem.mockImplementation(() => {
      throw new Error('Storage unavailable');
    });
    expect(mode()).toBe('off');
  } finally {
    vi.unstubAllGlobals();
  }
});

function observe(previous: WindCues, mode: WindCues['galeMode'], meanMs: number, effectiveMs: number): WindCues {
  return windCues(previous, { mode, meanMs, effectiveMs }, Math.PI / 2, Math.PI / 5, 1, 'full');
}

describe('gale cue', () => {
  it('uses the mean in cosmetic mode, even when the gust or lull crosses both thresholds', () => {
    expect(observe(initial, 'cosmetic', 12.5, 14).gale).toBe(false);
    const gale = observe(initial, 'cosmetic', 12.6, 11);
    expect(gale.gale).toBe(true);
    expect(observe(gale, 'cosmetic', 11.5, 10.5).gale).toBe(true);
    expect(observe(gale, 'cosmetic', 11.49, 13).gale).toBe(false);
  });

  it('uses the gusted speed with hysteresis in gameplay mode', () => {
    expect(observe(initial, 'gameplay', 12, 12.5).gale).toBe(false);
    const gale = observe(initial, 'gameplay', 12, 12.51);
    expect(gale.gale).toBe(true);
    expect(observe(gale, 'gameplay', 12, 11.5).gale).toBe(true);
    expect(observe(gale, 'gameplay', 12, 11.49).gale).toBe(false);
    expect(observe(gale, 'cosmetic', 12, 13).gale).toBe(false);
  });
});

it('holds the luffing cue through small reversals in sail fill', () => {
  const edge = Math.PI / 5;
  const wind = { mode: 'cosmetic', meanMs: 12, effectiveMs: 12 } as const;
  let cues = initial;
  for (const fill of [0.15, 0.17, 0.21, 0.17, 0.27]) {
    cues = windCues(cues, wind, edge + 0.08, edge, fill, 'full');
    expect(cues.luffing).toBe(true);
  }
  expect(windCues(cues, wind, edge + 0.08, edge, 0.3, 'full').luffing).toBe(false);
});

describe('current tack', () => {
  it('holds the last tack across the hull’s irons sector and switches when the ship bears away', () => {
    const starboard = currentTack(null, Math.PI / 3, false);
    expect(starboard).toBe('starboard');
    let cues = initial;
    for (const degrees of [35, 1, -1, -36.5]) {
      const signedAngle = (degrees * Math.PI) / 180;
      cues = windCues(
        cues,
        { mode: 'gameplay', meanMs: 12, effectiveMs: degrees > 0 ? 13 : 11 },
        Math.abs(signedAngle),
        Math.PI / 5,
        0,
        'full',
      );
      expect(cues.irons).toBe(true);
      expect(currentTack(starboard, signedAngle, cues.irons)).toBe('starboard');
    }
    expect(currentTack(starboard, -Math.PI / 3, false)).toBe('port');
    expect(currentTack(null, 0, true)).toBeNull();
  });

  it('holds the tack through the dead-downwind band on either side of the stern', () => {
    expect(currentTack(null, Math.PI, false)).toBeNull();
    expect(currentTack('port', -Math.PI + 0.02, false)).toBe('port');
    expect(currentTack('port', Math.PI - 0.02, false)).toBe('port');
    expect(currentTack('port', Math.PI - 0.07, false)).toBe('starboard');
  });
});
