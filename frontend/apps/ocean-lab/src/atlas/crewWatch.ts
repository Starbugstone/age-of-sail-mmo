import type { Reading } from './sailing';

type Watch = Pick<Reading, 'weighing' | 'rowing' | 'netsOut' | 'anchored' | 'sails' | 'speed'>;

/** What the hands are doing, in a few words for the captain's plate. */
export function crewWatch(ship: Watch, docked: boolean) {
  if (docked) return 'Alongside';
  if (ship.weighing) return 'At the windlass';
  if (ship.netsOut) return 'At the nets';
  if (ship.rowing) return 'At the oars';
  if (ship.anchored) return 'Anchor watch';
  if (ship.sails === 'furled') return ship.speed < 0.5 ? 'Standing by' : 'Sails stowed';
  return 'Tending sail';
}
