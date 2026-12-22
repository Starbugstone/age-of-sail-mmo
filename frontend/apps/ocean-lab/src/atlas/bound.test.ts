import { expect, it } from 'vitest';
import { boundFor, remainingM } from './bound';
import { towns } from './directory';
import type { Reading } from './sailing';

const venice = towns.find((t) => t.name === 'Venice')!;
const ground = (name: string, x: number) => ({ name, x, z: 5e6 }) as unknown as Reading['bank'];
const course = (legs: Reading['legs'], rest: Partial<Reading> = {}) =>
  boundFor({
    legs,
    following: null,
    contacts: [],
    bank: ground('Banco di Sotto', 1),
    offshoreBank: ground('Secca', 2),
    ...rest,
  });

it('names the port at the end of the course, not the next mark', () => {
  expect(course([{ x: 5e6, z: 5e6 }, venice.approach])).toMatchObject({ name: 'Venice', town: { id: venice.id } });
});

it('names a fishing ground, a ship being followed, or open water', () => {
  expect(course([{ x: 2, z: 5e6 }])!.name).toBe('Secca');
  expect(course([{ x: 9e6, z: 9e6 }])).toEqual({ name: 'open water', town: null });
  const contacts = [{ id: 7, name: 'Red Egret' }] as Reading['contacts'];
  expect(course([{ x: 0, z: 0 }], { following: 7, contacts })!.name).toBe('Red Egret');
  expect(course([])).toBeNull();
});

it('adds up the way along the marks', () => {
  expect(
    remainingM({ x: 0, z: 0 }, [
      { x: 0, z: 300 },
      { x: 400, z: 300 },
    ]),
  ).toBe(700);
});
