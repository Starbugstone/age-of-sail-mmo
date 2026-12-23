import type { ShipVisual } from '@aos/contracts';
import { twice } from '../later';
import type { shipDress as read } from './shipDress';

export const loadShipDress = () => twice(() => import('./shipDress'));

/**
 * Dresses a ship by her codes (dress.ts). The ornaments load with the first ship that wears one, so
 * `still` says, when they arrive, whether she is afloat and wants that dress yet.
 */
export async function turnOut(
  ship: Pick<ShipVisual, 'setDress'>,
  code: string | undefined,
  still: () => boolean,
  load: () => Promise<{ shipDress: typeof read }> = loadShipDress,
) {
  if (!code) return ship.setDress({});
  try {
    const { shipDress } = await load();
    if (still()) ship.setDress(shipDress(code));
  } catch (error) {
    console.warn('The ornaments did not load. The ship sails as the yard built her.', error);
  }
}
