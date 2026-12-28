import { describe, expect, it } from 'vitest';
import { parsePlan, reconcileOwner } from '@aos/net-sync';
import type { ShipMotionState } from '@aos/contracts';
import { connectionBadge, reconcilesOwner } from './connection';
import { multiplayerEnabled } from './flag';
import { correctedState, correctionGapM, observerPosition, ownerPose, reachedStop, voyageHelm } from './owner';

const local: ShipMotionState = {
  pos: { x: 100, z: 200 },
  headingRad: 1,
  speedMs: 3,
  yawRateRadS: 0.01,
  sails: 'full',
  sailFill: 1,
  grounded: false,
};

describe('owner reconciliation on the lab simulator', () => {
  it('uses the accepted trajectory for the sky even when local prediction diverges', () => {
    const plan = parsePlan({
      v: 1,
      actorId: 1,
      sceneId: 'sea:mediterranean',
      epoch: 1,
      rev: 1,
      t0: 1000,
      start: { x: 10, z: 100, h: 0, v: 0 },
      legs: [],
      endMs: 1000,
      end: 'arrived',
    });
    const predicted = { x: 100000, z: 200000 };
    expect(observerPosition(plan, 1500, predicted)).toEqual({ x: 10, z: 100 });
    expect(observerPosition(null, 1500, predicted)).toEqual(predicted);
  });
  it('switches propulsion at the planned bend, even between syncs, then ships the oars before arrival', () => {
    const raw = {
      v: 1,
      actorId: 1,
      sceneId: 'sea:mediterranean',
      epoch: 1,
      rev: 2,
      t0: 1000,
      start: { x: 10, z: 100, h: 0, v: 0 },
      legs: [
        { ms: 500, w: 0, vt: 4, tau: 4, s: 4.3, drive: 'reefed' },
        { ms: 500, w: -0.1, vt: 0, tau: 4, s: 1.35, drive: 'oars' },
        { ms: 1000, w: 0, vt: 1.2, tau: 4, s: 4.3 },
        { ms: 1000, w: 0, vt: 0, tau: 5.2, s: 4.3, drive: 'furled' },
      ],
      endMs: 4000,
      end: 'arrived',
      intent: { seq: 1, headingDeg: 0, sails: 'reefed', rowing: false },
    };
    const plan = parsePlan(raw);
    expect(voyageHelm(plan, 1499)).toEqual({ sails: 'reefed', rowing: false, rudder: 0 });
    expect(voyageHelm(plan, 1500)).toEqual({ sails: 'furled', rowing: true, rudder: -1 });
    expect(voyageHelm(plan, 2500)).toEqual({ sails: 'furled', rowing: true, rudder: 0 });
    expect(voyageHelm(plan, 3000)).toEqual({ sails: 'furled', rowing: false, rudder: 0 });
    expect(voyageHelm(plan, 4000)).toEqual({ sails: 'furled', rowing: false, rudder: 0 });
    expect(() => parsePlan({ ...raw, legs: raw.legs.map((leg) => ({ ...leg, drive: 'invalid' })) })).toThrow();
  });

  it('resumes at the actual end of the track only after reaching the active mark', () => {
    const mark = { x: 10, z: 105 };
    const plan = parsePlan({
      v: 1,
      actorId: 1,
      sceneId: 'sea:mediterranean',
      epoch: 1,
      rev: 2,
      t0: 1000,
      start: { x: 10, z: 100, h: 0, v: 5 },
      legs: [{ ms: 1000, w: 0, vt: 5, tau: 4, s: 1 }],
      endMs: 2000,
      end: 'arrived',
      intent: { seq: 1, headingDeg: 0, sails: 'full', rowing: false, stopAt: mark },
    });
    expect(reachedStop(plan, mark, 1999)).toBeNull();
    expect(reachedStop(plan, mark, 90000)).toMatchObject({ x: 10, z: 105 });
    expect(reachedStop(plan, { ...mark, z: 110 }, 90000)).toBeNull();
    expect(reachedStop({ ...plan, end: 'coast' }, mark, 90000)).toBeNull();
  });

  it('leaves the simulator alone inside the deadband', () => {
    const server = { x: 103, z: 200, h: 1.02 };
    const corrected = reconcileOwner(ownerPose(local), server, 1 / 60);
    expect(correctedState(local, corrected)).toBeNull();
  });

  it('moves only position and heading towards the plan beyond the deadband', () => {
    const server = { x: 130, z: 200, h: 1.5 };
    const corrected = reconcileOwner(ownerPose(local), server, 0.1);
    const next = correctedState(local, corrected)!;
    expect(next.pos.x).toBeGreaterThan(100);
    expect(next.pos.x).toBeLessThan(130);
    expect(next.headingRad).toBeGreaterThan(1);
    expect({ ...next, pos: local.pos, headingRad: local.headingRad }).toEqual(local);
    expect(correctionGapM(next, server)).toBeLessThan(correctionGapM(local, server));
  });

  it('snaps far from the plan', () => {
    const server = { x: 900, z: 200, h: 0.5 };
    const corrected = reconcileOwner(ownerPose(local), server, 1 / 60);
    expect(corrected.snapped).toBe(true);
    expect(correctedState(local, corrected)!.pos).toEqual({ x: 900, z: 200 });
  });

  it('closes the same gap whatever the frame rate', () => {
    const server = { x: 140, z: 200, h: 1 };
    const run = (fps: number) => {
      let state = local;
      for (let i = 0; i < fps * 2; i++)
        state = correctedState(state, reconcileOwner(ownerPose(state), server, 1 / fps)) ?? state;
      return state.pos.x;
    };
    expect(run(20)).toBeCloseTo(run(144), 6);
  });
});

describe('connection badge and flag', () => {
  it('names every state in text', () => {
    expect(connectionBadge('live').text).toBe('Live');
    expect(connectionBadge('reconnecting').text).toBe('Reconnecting…');
    expect(connectionBadge('reconnecting', 'The shared sea is full of guests.', 'guest_capacity').text).toBe(
      'The sea is full',
    );
    expect(connectionBadge('superseded').text).toBe('Controlled in another tab');
    expect(connectionBadge('signed_out').text).toBe('Signed out');
    expect(connectionBadge('stopped', 'Unknown hull').detail).toBe('Unknown hull');
  });

  it('reconciles the owner only while the session holds the helm', () => {
    expect(reconcilesOwner('live')).toBe(true);
    expect(reconcilesOwner('reconnecting')).toBe(true);
    expect(reconcilesOwner('superseded')).toBe(false);
    expect(reconcilesOwner('signed_out')).toBe(false);
  });

  it('turns on only for mp=1', () => {
    expect(multiplayerEnabled('?mp=1&hull=lateen-coaster')).toBe(true);
    expect(multiplayerEnabled('?mp=0')).toBe(false);
    expect(multiplayerEnabled('')).toBe(false);
    expect(multiplayerEnabled(new URLSearchParams('mp=true'))).toBe(false);
  });
});
