import { describe, expect, it } from 'vitest';
import { FirstVoyage, LESSONS, parts } from './firstVoyage';
import { reading } from './readingFixture';
import type { Reading } from './sailing';
import { memoryStore } from './soloStore';

const facts = (ship: Partial<Reading> = {}, docked = false, touch = false) => ({ ship: reading(ship), docked, touch });
const mark = { x: 0, z: 9000 };

describe('hints of a first voyage', () => {
  it('leads from the first sail to the first port, one thing at a time', () => {
    const voyage = new FirstVoyage(memoryStore());
    const said = (ship: Partial<Reading>, docked = false) => {
      voyage.observe(facts(ship, docked));
      return voyage.hint(facts(ship, docked))?.lesson;
    };
    expect(said({ range: 4000 })).toBe('sail');
    expect(said({ sails: 'full' })).toBeUndefined();
    expect(said({ sails: 'full', speed: 3 })).toBe('steer');
    voyage.learn('steer');
    expect(said({ sails: 'full', speed: 3 })).toBe('look');
    voyage.learn('look');
    expect(said({ sails: 'full', speed: 3 })).toBeUndefined();
    expect(said({})).toBeUndefined();
    expect(said({}, true)).toBe('trade');
    expect(said({ laden: true }, true)).toBe('course');
    expect(said({ laden: true, target: mark, legs: [mark], range: 9000 })).toBeUndefined();
    expect(said({ laden: true, target: mark, legs: [mark], range: 2000 })).toBe('arrive');
    expect(said({ laden: true }, true)).toBeUndefined();
    expect(voyage.over).toBe(true);
  });

  it('never explains what the captain has already done, now or on the next visit', () => {
    const store = memoryStore();
    const voyage = new FirstVoyage(store);
    voyage.observe(facts({ target: mark, legs: [mark], laden: true }));
    const again = new FirstVoyage(store);
    expect(again.hint(facts())).toBeUndefined();
    expect(again.hint(facts({}, true))).toBeUndefined();
    again.dismiss();
    expect(new FirstVoyage(store).over).toBe(true);
  });

  it('names the controls the captain has', () => {
    const voyage = new FirstVoyage(memoryStore());
    expect(voyage.hint(facts({ range: 4000 }))!.text).toContain('Press W');
    const touch = voyage.hint(facts({ range: 4000 }, false, true))!.text;
    expect(parts(touch).slice(0, 2)).toEqual([
      { icon: undefined, text: 'Tap ' },
      { icon: 'moreSail', text: 'Raise sail' },
    ]);
  });

  it('survives unreadable storage', () => {
    const store = memoryStore();
    store.setItem('maestrale.mediterranean.first-voyage.v1', '{"sail":');
    expect(new FirstVoyage(store).hint(facts())?.lesson).toBe(LESSONS[0]);
  });
});
