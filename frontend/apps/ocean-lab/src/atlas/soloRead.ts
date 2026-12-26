/** Reads one part of a solo save after the other, so that damage to one costs none of the rest (soloMend.ts). */
export interface Found<T> {
  save: T;
  /** Names of what could not be read, for the captain. */
  lost: string[];
}
type Fits = (value: unknown, key: string) => boolean;

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function amount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1e12;
}
export const finite = (value: unknown): value is number => Number.isFinite(value);
export const text = (value: unknown): value is string => typeof value === 'string';
export const orNull = (fits: Fits) => (value: unknown) => value === null || fits(value, '');

/** Null for a save that has not begun, undefined for one of which nothing can be read, such as the text `null`. */
export function parse(saved: string | null): Record<string, unknown> | null | undefined {
  if (saved === null) return null;
  try {
    const value: unknown = JSON.parse(saved);
    return record(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps the parts of `save` that fit and names the others. A part that an older release did not write is left out. */
export function sift(save: Record<string, unknown>) {
  const lost = new Set<string>();
  return {
    save,
    lost,
    one: (part: string, fits: Fits, name: string) => {
      if (!(part in save) || fits(save[part], part)) return;
      lost.add(name);
      delete save[part];
    },
    rows: (part: string, fits: Fits, name: string) => {
      if (!(part in save)) return;
      const all = record(save[part]) ? Object.entries(save[part]) : [];
      const good = all.filter(([key, row]) => fits(row, key));
      if (!record(save[part]) || good.length < all.length) lost.add(name);
      save[part] = Object.fromEntries(good);
    },
    list: (part: string, fits: Fits, name: string) => {
      if (!(part in save)) return;
      const all: unknown[] = Array.isArray(save[part]) ? save[part] : [];
      const good = all.filter((row) => fits(row, part));
      if (!Array.isArray(save[part]) || good.length < all.length) lost.add(name);
      save[part] = good;
    },
  };
}
