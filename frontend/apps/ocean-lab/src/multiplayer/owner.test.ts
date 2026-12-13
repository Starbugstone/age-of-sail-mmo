import { describe, expect, it } from 'vitest';
import { reconcileOwner } from '@aos/net-sync';
import type { ShipMotionState } from '@aos/contracts';
import { connectionBadge, reconcilesOwner } from './connection';
import { multiplayerEnabled } from './flag';
import { correctedState, correctionGapM, ownerPose } from './owner';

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
