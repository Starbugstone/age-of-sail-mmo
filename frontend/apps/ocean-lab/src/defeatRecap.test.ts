import { expect, it } from 'vitest';
import { defeatRecap } from './defeatRecap';

it('reports damage taken in a collision, independently of damage dealt or remaining cargo', () => {
  const text = defeatRecap({
    event: 'ram',
    amount: 25,
    impact: { at: { x: 0, z: 0 }, taken: 7, power: 26 },
    plunder: { wine: 1, 'olive-oil': 3 },
  });
  expect(text).toContain('Red Kestrel · collision −7');
  expect(text).toContain('Your hull fell to 0. Rescued with 10 hull.');
  expect(text).toContain('Lost 1 cask of wine, 3 jars of olive oil.');
});

it('distinguishes an empty hold from a legacy save, and repulsion from a reduced shot', () => {
  const repelled = defeatRecap({ event: 'repelled', amount: 4, plunder: {} });
  expect(repelled).toContain('boarding repelled −4');
  expect(repelled).toContain('No cargo lost.');
  const blocked = defeatRecap({ event: 'block', amount: 1 });
  expect(blocked).toContain('cannon hit through brace −1');
  expect(blocked).toContain('Cargo loss unrecorded.');
});
