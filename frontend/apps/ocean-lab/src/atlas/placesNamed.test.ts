import { expect, it } from 'vitest';
import { towns } from './directory';
import { portsNamed } from './placesNamed';

const id = (name: string) => towns.find((t) => t.name === name)!.id;

it('finds the ports a line names, once each and in order', () => {
  expect(portsNamed(['“Word from Genoa is they want grain.”', 'Naples pays more than Genoa.'])).toEqual([
    id('Genoa'),
    id('Naples'),
  ]);
});
it('reads the longest name and never part of a word', () => {
  expect(portsNamed(['Bound for Torre del Greco'])).toEqual([id('Torre del Greco')]);
  expect(portsNamed(['The Genoans complain'])).toEqual([]);
  expect(portsNamed(['The market is quiet today.'])).toEqual([]);
});
