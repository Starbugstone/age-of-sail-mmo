import type { ShipDress } from '@aos/contracts';
import catalogue from '@shared/data/captain/stories/ornaments.json';

/**
 * What a captain hangs on the ship (docs/stories.md#on-the-ship). One code per slot, joined by
 * points, is all that travels: `0` is the yard's own work and an unknown code shows as that.
 */
export type Slot = 'figurehead' | 'emblem' | 'lantern' | 'trim' | 'pennant' | 'name';
export interface Ornament {
  readonly id: string;
  readonly slot: Slot;
  readonly code: number;
  readonly title: string;
  readonly how: string;
  readonly free?: boolean;
  readonly look: Record<string, unknown>;
}
export type Dress = Partial<Record<Slot, string>>;
export const slots = catalogue.slots as readonly { readonly id: Slot; readonly name: string }[];
export const ornaments = catalogue.ornaments as unknown as readonly Ornament[];
export const ornamentById = new Map(ornaments.map((o) => [o.id, o]));

export function dressOf(code = ''): Dress {
  const codes = code.split('.').map(Number);
  return Object.fromEntries(
    slots.flatMap(({ id }, i) => {
      const worn = ornaments.find((o) => o.slot === id && o.code === codes[i]);
      return worn ? [[id, worn.id]] : [];
    }),
  );
}
export function dressCode(dress: Dress) {
  const codes = slots.map(({ id }) => ornamentById.get(dress[id] ?? '')?.code ?? 0);
  return codes.some(Boolean) ? codes.join('.') : '';
}
/** The same for the shipwright. */
export function shipDress(code?: string): ShipDress {
  const { figurehead, emblem, lantern, trim, pennant, name } = dressOf(code);
  const look = (id?: string) => ornamentById.get(id ?? '')?.look;
  const { pattern, pigment } = (look(emblem) ?? {}) as { pattern?: string; pigment?: never };
  const { design, colours } = (look(pennant) ?? {}) as { design?: string; colours?: never };
  return {
    figurehead: figurehead?.slice('figurehead-'.length),
    mark: pattern ? { pattern, pigment: pigment! } : undefined,
    lantern: look(lantern)?.rgb as ShipDress['lantern'],
    paint: look(trim)?.paint as ShipDress['paint'],
    flag: design ? { design, colours: colours! } : undefined,
    board: look(name)?.board as string | undefined,
  } as ShipDress;
}
