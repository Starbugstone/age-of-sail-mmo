import type { HullDefinition } from './model';

export const SEAWATER_DENSITY = 1025;
export const GRAVITY = 9.81;

export function waterplaneArea(hull: HullDefinition): number {
  return hull.cargoCapacityKg / (SEAWATER_DENSITY * (hull.draftLoadedM - hull.draftEmptyM));
}
export function draftAtCargoMass(hull: HullDefinition, cargoKg: number): number {
  if (!Number.isFinite(cargoKg) || cargoKg < 0 || cargoKg > hull.cargoCapacityKg)
    throw new RangeError('Cargo mass outside hull capacity');
  return hull.draftEmptyM + cargoKg / (SEAWATER_DENSITY * waterplaneArea(hull));
}
