import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureShot, wantsCaptureShot } from './captureShot';

const SHOT = '?shot=1&pos=-190000,790000&heading=135&utc=2026-06-21T14:00:00Z';

afterEach(() => vi.unstubAllEnvs());

describe('capture shot parameters', () => {
  it('reads a full shot on a dev server', () => {
    const shot = captureShot(
      SHOT +
        '&t=40&zoom=0.12&orbit=30&sea=storm&windFrom=30&windKn=40&speedKn=6&sails=reefed&hud=0&dress=1.0.2.0.0.3&mark=-189000,790500',
      false,
    )!;
    expect(shot.pos).toEqual({ x: -190000, z: 790000 });
    expect(shot.headingRad).toBeCloseTo((135 * Math.PI) / 180, 12);
    expect(shot.utcMs).toBe(Date.UTC(2026, 5, 21, 14));
    expect(shot.timeSec).toBe(40);
    expect(shot.zoom).toBe(0.12);
    expect(shot.orbitRad).toBeCloseTo(Math.PI / 6, 12);
    expect(shot.sea).toBe('storm');
    expect(shot.windFromRad).toBeCloseTo(Math.PI / 6, 12);
    expect(shot.windSpeedMs).toBeCloseTo(40 * 0.514444, 3);
    expect(shot.speedMs).toBeCloseTo(6 * 0.514444, 3);
    expect(shot.sails).toBe('reefed');
    expect(shot.hud).toBe(false);
    expect(shot.dress).toBe('1.0.2.0.0.3');
    expect(shot.mark).toEqual({ x: -189000, z: 790500 });
    expect(() => captureShot(SHOT + '&mark=here', false)).toThrow('mark=here');
    expect(() => captureShot(SHOT + '&dress=gold', false)).toThrow('dress=gold');
    expect(shot.paused).toBe(true);
  });

  it('holds the clock, furls and keeps the game camera and weather unless told otherwise', () => {
    expect(captureShot(SHOT, false)).toMatchObject({
      timeSec: 100,
      paused: true,
      zoom: null,
      orbitRad: null,
      sea: null,
      windFromRad: null,
      windSpeedMs: null,
      speedMs: 0,
      sails: 'furled',
      hud: true,
    });
    expect(captureShot(SHOT + '&paused=0', false)!.paused).toBe(false);
  });

  it('is inert without shot=1', () => {
    expect(captureShot('?pos=1,2&heading=0&utc=2026-06-21T14:00:00Z', false)).toBeNull();
    expect(captureShot(SHOT.replace('shot=1', 'shot=0'), false)).toBeNull();
    expect(captureShot('', false)).toBeNull();
  });

  it('is inert on the shared sea', () => {
    expect(wantsCaptureShot(SHOT, true)).toBe(false);
    expect(captureShot(SHOT, true)).toBeNull();
    // ?mp=1 asks for the shared sea even where this build cannot join it.
    expect(captureShot(SHOT + '&mp=1', false)).toBeNull();
    expect(captureShot(SHOT + '&mp=0', false)).toBeNull();
  });

  it('is inert in a production build', () => {
    vi.stubEnv('DEV', false);
    expect(wantsCaptureShot(SHOT, false)).toBe(false);
    expect(captureShot(SHOT, false)).toBeNull();
    // Not even a malformed request is read.
    expect(captureShot('?shot=1&pos=nowhere', false)).toBeNull();
  });

  it('refuses a shot it cannot frame exactly instead of falling back', () => {
    const refused = (query: string) => {
      try {
        captureShot(query, false);
      } catch (error) {
        return (error as Error).message;
      }
      return 'accepted';
    };
    expect(refused('?shot=1&heading=10&utc=2026-06-21T14:00:00Z')).toContain('pos=');
    expect(refused('?shot=1&pos=1,2,3&heading=10&utc=2026-06-21T14:00:00Z')).toContain('pos=1,2,3');
    expect(refused('?shot=1&pos=1,2&utc=2026-06-21T14:00:00Z')).toContain('heading is required');
    expect(refused('?shot=1&pos=1,2&heading=10')).toContain('utc=');
    // A date without a zone would depend on the machine's time zone.
    expect(refused('?shot=1&pos=1,2&heading=10&utc=2026-06-21T14:00:00')).toContain('utc=');
    expect(refused(SHOT + '&zoom=1.5')).toContain('zoom=1.5');
    expect(refused(SHOT + '&sea=typhoon')).toContain('sea=typhoon');
    expect(refused(SHOT + '&sails=spinnaker&windKn=90')).toMatch(/windKn=90.*sails=spinnaker/);
    expect(refused(SHOT + '&paused=maybe')).toContain('paused=maybe');
  });
});
