import { describe, expect, it } from 'vitest';
import { crossing, roughly } from './crossing';
import { towns } from './directory';
import { reading } from './readingFixture';

const port = (name: string) => towns.find((t) => t.name === name)!;

describe('how long a crossing takes', () => {
  it('is as coarse as the forecast it rests on', () => {
    expect([20, 61, 3300, 5000, 7200, 16_500, 200_000].map(roughly)).toEqual([
      '1 min',
      '2 min',
      '55 min',
      '1½ h',
      '2 h',
      '4½ h',
      '2 d',
    ]);
    expect(roughly(Infinity)).toBe('');
  });

  it('tells a short hop from a long passage, whatever the ship is doing at the quay', () => {
    const ship = reading({ windFromRad: 0.9, windSpeedMs: 6.5 });
    const venice = port('Venice');
    expect(crossing(ship, venice, port('Chioggia'))).toMatch(/^\d\d min$/);
    expect(crossing(ship, venice, port('Pula'))).toMatch(/^\d½? h$/);
    expect(crossing({ ...ship, speed: 9, pos: { x: 0, z: 0 } }, venice, port('Pula'))).toBe(
      crossing(ship, venice, port('Pula')),
    );
  });
});
