/** Builders shared by this package's tests. Not part of the public API. */
import type { Leg, MovementPlan, PlanStart, RosterEntry } from './protocol';

export const T0 = 1797163200000;

export interface PlanSpec {
  actorId?: number;
  sceneId?: string;
  epoch?: number;
  rev?: number;
  t0?: number;
  start?: Partial<PlanStart>;
  legs?: Leg[];
}

/** A valid plan. By default: actor 1 sailing north at 5 m/s for 30 s from the origin. */
export function makePlan(spec: PlanSpec = {}): MovementPlan {
  const t0 = spec.t0 ?? T0;
  const legs = spec.legs ?? [{ ms: 30000, w: 0, vt: 5, tau: 4.4, s: 4.3 }];
  return {
    v: 1,
    actorId: spec.actorId ?? 1,
    sceneId: spec.sceneId ?? 'sea:lab-region',
    epoch: spec.epoch ?? 1,
    rev: spec.rev ?? 1,
    t0,
    start: { x: 0, z: 0, h: 0, v: 5, ...spec.start },
    legs,
    endMs: legs.reduce((sum, leg) => sum + leg.ms, t0),
    end: 'open',
    wind: { rev: 4471, fromDeg: 244, kn: 13, sea: 'breeze' },
  };
}

export function makeEntry(actorId: number, spec: PlanSpec = {}): RosterEntry {
  return {
    actorId,
    kind: 'captain',
    name: `Captain ${actorId}`,
    hullId: 'lateen-coaster',
    plan: makePlan({ ...spec, actorId }),
  };
}
