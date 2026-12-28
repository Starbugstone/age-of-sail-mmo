import { nextLeg, workTitle } from '../calling/callingGuide';
import type { CargoPlan } from '../cargoPlan';
import { legsOf, needed, turning, type Task } from '../calling/callingRules';
import { nextStep, progress, type Bearings, type Step } from './logGuide';
import { reachOfGoal, reachOfTask, type Reach } from '../quest/reach';
import { paths, type Goal, type LogState } from './logRules';

/**
 * What the captain is after now: a goal of the log or a commission in hand. The tracker and the chart
 * show its one next step. A goal of trade follows the buyer the cargo aboard was loaded for. A
 * commission names its own port, so there that buyer changes nothing.
 */
export interface Pursuit {
  readonly title: string;
  readonly kicker: string;
  /** How far its outcome reaches. */
  readonly reach: Reach;
  /** How far it has come, from 0 to 1, when that can be measured. */
  readonly share?: number;
  readonly step: (ship: Bearings, plan?: CargoPlan) => Step;
}

/** `shared`: the captain sails the shared sea. */
export function goalPursuit(goal: Goal, log: LogState, shared: boolean): Pursuit {
  const { now } = progress(log, goal);
  const count = (value: number) => (goal.measure.endsWith('Minor') ? Math.floor(value / 100) : value);
  const counted = goal.target > 1;
  return {
    title: goal.title,
    kicker: paths.find((p) => p.id === goal.path)!.name + (counted ? ` · ${count(now)} of ${count(goal.target)}` : ''),
    reach: reachOfGoal(goal, shared),
    ...(counted && { share: now / goal.target }),
    step: (ship, plan) => nextStep(goal, log, ship, plan),
  };
}

export function workPursuit(task: Task): Pursuit {
  const legs = legsOf(task);
  // The port where it ends is the last stage.
  const stages = legs.length + 1;
  const part = turning(task) ? 0 : task.count / needed(task, legs[task.leg]!);
  return {
    title: workTitle(task),
    kicker: `Commission · ${task.leg + 1} of ${stages}`,
    reach: reachOfTask(task),
    share: (task.leg + part) / stages,
    step: (ship) => nextLeg(task, ship),
  };
}
