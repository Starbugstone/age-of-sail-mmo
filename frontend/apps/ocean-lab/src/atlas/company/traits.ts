import data from '@shared/data/captain/callings/callings.json';
import type { SoloStore } from '../soloStore';
import type { Skill } from './companyRules';

/** Small habits a captain earns in a calling (docs/commissions.md#traits). They add to what officers do. */
export interface Trait {
  readonly id: string;
  readonly name: string;
  readonly text: string;
  readonly effects: Skill;
  /** Its place in the ship's movement plan, for a trait the sea feels. */
  readonly bit?: number;
  /** Only the shared sea has tolls and repairs. */
  readonly shared?: true;
}
export const traits = data.traits as readonly Trait[];
export const traitById = new Map(traits.map((t) => [t.id, t]));

/** A solo or guest voyage's callings and commission, beside its officers (calling/soloCalling.ts). */
export const soloCallingKey = 'maestrale.captain.calling.v1';
export function soloTraits(store: SoloStore): readonly string[] {
  try {
    const saved = JSON.parse(store.getItem(soloCallingKey) ?? 'null') as { record?: { traits?: string[] } } | null;
    return saved?.record?.traits ?? [];
  } catch {
    return [];
  }
}
