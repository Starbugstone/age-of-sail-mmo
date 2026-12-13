import { clamp } from '@aos/contracts';
import { patrol as p } from './patrol';
import { condition } from './shipyard';
import type { TradeLabSave } from './rules';

export interface Crew {
  hands: number;
  level: number;
  arms: keyof typeof p.arms;
}

/** Hull damage ties up hands with pumping and damage control on either ship. */
export function crewStrength(crew: Crew, hullFraction: number) {
  return crew.hands * (1 + 0.12 * (crew.level - 1)) * p.arms[crew.arms] * (0.35 + 0.65 * hullFraction);
}

export function boardingOdds(save: TradeLabSave) {
  const { captain, encounter } = save;
  const opponent = p.tactics[save.patrolPlan]!;
  const yours: Crew = {
    hands: Math.max(2, p.crew[captain.hull] - (encounter?.wounded ?? 0)),
    level: p.crewLevels.filter((min) => captain.victories >= min).length,
    arms: captain.owned.includes('arms') ? 'Pistols' : 'Cutlasses',
  };
  const theirs: Crew = { hands: p.crew['three-mast-trader'], level: opponent.level, arms: opponent.arms };
  const a = crewStrength(yours, condition(captain).hull / p.hull);
  const b = crewStrength(theirs, (encounter?.enemy ?? p.enemyHull) / p.enemyHull);
  // The Kestrel's boarding party has left its own deck exposed.
  const bonus = encounter?.rush?.stage === 'latched' ? p.rush.counterBonus : 0;
  const chance = clamp(Math.round(100 / (1 + (b / a) ** 1.5)) + bonus, 5, 95);
  return { yours, theirs, chance };
}
