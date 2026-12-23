import type { ShipDress } from '@aos/contracts';
import { carve } from '@aos/ships/carving';
import { dressOf, ornamentById } from './dress';

/** A ship's codes as the shipwright reads them. */
export function shipDress(code: string): ShipDress {
  const { figurehead, emblem, lantern, trim, pennant, name } = dressOf(code);
  const look = (id?: string) => ornamentById.get(id ?? '')?.look;
  const { pattern, pigment } = (look(emblem) ?? {}) as { pattern?: string; pigment?: never };
  const { design, colours } = (look(pennant) ?? {}) as { design?: string; colours?: never };
  return {
    carving: carve(figurehead?.slice('figurehead-'.length), look(name)?.board as string | undefined),
    mark: pattern ? { pattern, pigment: pigment! } : undefined,
    lantern: look(lantern)?.rgb as ShipDress['lantern'],
    paint: look(trim)?.paint as ShipDress['paint'],
    flag: design ? { design, colours: colours! } : undefined,
  };
}
