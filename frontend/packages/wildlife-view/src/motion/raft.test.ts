import { expect, it } from 'vitest';
import { FLUSH_RANGE_M, RAFT_GONE_SEC, createRaftBird, raftBird, raftRadiusM } from './raft';

const away = 0.7;
it('rests in a loose raft until it is put up', () => {
  for (let i = 0; i < 16; i++) {
    const b = raftBird(91, i, -1, away, createRaftBird());
    expect(b.flying).toBe(false);
    expect(b.heightM).toBe(0);
    expect(Math.hypot(b.dx, b.dz)).toBeLessThan(raftRadiusM(16) + 1);
  }
});

it('flies off smoothly, away from the ship, at a speed a gull can make', () => {
  let fastest = 0,
    steepest = 0,
    sharpest = 0;
  for (let i = 0; i < 16; i++) {
    const b = raftBird(91, i, 0, away, createRaftBird());
    let { dx, dz, heightM, headingRad } = b;
    for (let t = 0.05; t < RAFT_GONE_SEC; t += 0.05) {
      raftBird(91, i, t, away, b);
      fastest = Math.max(fastest, Math.hypot(b.dx - dx, b.dz - dz) / 0.05);
      steepest = Math.max(steepest, Math.abs(b.heightM - heightM));
      sharpest = Math.max(
        sharpest,
        Math.abs(Math.atan2(Math.sin(b.headingRad - headingRad), Math.cos(b.headingRad - headingRad))),
      );
      ({ dx, dz, heightM, headingRad } = b);
    }
    // It has gone well clear of where the ship came from, and flies where it points.
    expect(b.dx * Math.sin(away) + b.dz * Math.cos(away)).toBeGreaterThan(4 * FLUSH_RANGE_M);
    expect(b.heightM).toBeGreaterThan(5);
  }
  expect(fastest).toBeLessThan(11);
  expect(steepest).toBeLessThan(0.16);
  expect(sharpest).toBeLessThan(0.15);
});
