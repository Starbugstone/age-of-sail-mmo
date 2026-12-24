import { nextLeg, workTitle } from '../calling/callingGuide';
import { legsOf, needed, turning, type CallingRecord, type Task } from '../calling/callingRules';
import { nextStep, progress, type Bearings, type Step } from './logGuide';
import { paths, type Goal, type LogState } from './logRules';

/** What the captain is after now: a goal of the log or a commission in hand. The tracker and the chart show it. */
export interface Pursuit {
  readonly title: string;
  readonly kicker: string;
  /** How far it has come, from 0 to 1, when that can be measured. */
  readonly share?: number;
  readonly step: (ship: Bearings) => Step;
}

export function goalPursuit(goal: Goal, log: LogState): Pursuit {
  const { now } = progress(log, goal);
  const count = (value: number) => (goal.measure.endsWith('Minor') ? Math.floor(value / 100) : value);
  const counted = goal.target > 1;
  return {
    title: goal.title,
    kicker: paths.find((p) => p.id === goal.path)!.name + (counted ? ` · ${count(now)} of ${count(goal.target)}` : ''),
    ...(counted && { share: now / goal.target }),
    step: (ship) => nextStep(goal, log, ship),
  };
}

export function workPursuit(task: Task, record: CallingRecord): Pursuit {
  const legs = legsOf(task);
  // The port where it ends is the last stage.
  const stages = legs.length + 1;
  const part = turning(task) ? 0 : task.count / needed(task, legs[task.leg]!);
  return {
    title: workTitle(task),
    kicker: `Commission · ${task.leg + 1} of ${stages}`,
    share: (task.leg + part) / stages,
    step: (ship) => nextLeg(task, record, ship),
  };
}
