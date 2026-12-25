import { patrons, works } from '@shared/data/captain/callings/tales.json';

/** The words of the works and their patrons: for the page, the slips and nothing the rules need (docs/client.md#loading). */
export interface Tale {
  readonly ask: string;
  readonly brief: string;
  readonly turn: string;
  readonly ends: readonly { readonly name: string; readonly stake: string; readonly done: string }[];
}
export { patrons };
export const patronById = new Map(patrons.map((p) => [p.id, p]));
const tales: Readonly<Record<string, Tale>> = works;
export const taleOf = (work: string) => tales[work]!;
