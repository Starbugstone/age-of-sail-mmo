import { Body, GeoVector, Illumination, MakeTime, Observer, ObserverVector, Rotation_EQJ_HOR } from 'astronomy-engine';
export { starDirection, starTint } from './starMath';

export interface SkyObserver {
  utcMs: number;
  lat: number;
  lon: number;
  localNorth: number;
}
export interface SkyVector {
  x: number;
  y: number;
  z: number;
}
export interface SkyBody extends SkyVector {
  magnitude: number;
}
export interface CelestialState {
  observer: SkyObserver;
  rotation: number[];
  moon: SkyBody;
  moonLight: SkyVector;
  moonFraction: number;
  moonRadius: number;
  planets: SkyBody[];
}

const AU_KM = 149597870.7;
const MINUTE = 60000;
const BODIES = [Body.Moon, Body.Mercury, Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn] as const;
interface OrbitSample {
  vectors: SkyVector[];
  magnitudes: number[];
  sun: SkyVector;
}
function orbitalSample(utcMs: number): OrbitSample {
  const date = new Date(utcMs);
  const light = BODIES.map((body) => Illumination(body, date));
  return {
    vectors: BODIES.map((body) => GeoVector(body, date, true)),
    magnitudes: light.map((value) => value.mag),
    sun: GeoVector(Body.Sun, date, true),
  };
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function interpolate(a: SkyVector, b: SkyVector, t: number): SkyVector {
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t) };
}
export function rotateSky(rotation: readonly number[], v: SkyVector): SkyVector {
  return {
    x: rotation[0]! * v.x + rotation[3]! * v.y + rotation[6]! * v.z,
    y: rotation[1]! * v.x + rotation[4]! * v.y + rotation[7]! * v.z,
    z: rotation[2]! * v.x + rotation[5]! * v.y + rotation[8]! * v.z,
  };
}
const normalized = (v: SkyVector): SkyVector => {
  const length = Math.hypot(v.x, v.y, v.z);
  if (length === 0) return { x: 1, y: 0, z: 0 };
  return { x: v.x / length, y: v.y / length, z: v.z / length };
};

/** Visual state only. The caller supplies authoritative UTC and the accepted captain pose. */
export class CelestialClock {
  private epoch = NaN;
  private start!: OrbitSample;
  private end!: OrbitSample;
  at(observer: SkyObserver): CelestialState {
    const epoch = Math.floor(observer.utcMs / MINUTE) * MINUTE;
    if (epoch !== this.epoch) {
      this.start = epoch === this.epoch + MINUTE ? this.end : orbitalSample(epoch);
      this.end = orbitalSample(epoch + MINUTE);
      this.epoch = epoch;
    }
    const time = MakeTime(new Date(observer.utcMs));
    const eye = new Observer(observer.lat, observer.lon, 0);
    const offset = ObserverVector(time, eye, false);
    const { rot } = Rotation_EQJ_HOR(time, eye);
    const c = Math.cos(observer.localNorth),
      s = Math.sin(observer.localNorth);
    // Astronomy Engine HOR is north, west, up. The scene is east, up, north.
    const rotation = rot.flatMap((column) => [
      -c * column[1]! - s * column[0]!,
      column[2]!,
      -s * column[1]! + c * column[0]!,
    ]);
    const t = (observer.utcMs - epoch) / MINUTE;
    const vectors = this.start.vectors.map((v, i) => interpolate(v, this.end.vectors[i]!, t));
    const bodies = vectors.map((v, i) => ({
      ...normalized(rotateSky(rotation, { x: v.x - offset.x, y: v.y - offset.y, z: v.z - offset.z })),
      magnitude: mix(this.start.magnitudes[i]!, this.end.magnitudes[i]!, t),
    }));
    const moon = vectors[0]!;
    const sun = interpolate(this.start.sun, this.end.sun, t);
    const moonLight = normalized(rotateSky(rotation, { x: sun.x - moon.x, y: sun.y - moon.y, z: sun.z - moon.z }));
    const moonDirection = bodies[0]!;
    return {
      observer,
      rotation,
      moon: bodies[0]!,
      moonLight,
      moonFraction:
        (1 - moonLight.x * moonDirection.x - moonLight.y * moonDirection.y - moonLight.z * moonDirection.z) / 2,
      moonRadius: Math.asin(1737.4 / (AU_KM * Math.hypot(moon.x - offset.x, moon.y - offset.y, moon.z - offset.z))),
      planets: bodies.slice(1),
    };
  }
}

interface Shower {
  name: string;
  month: number;
  day: number;
  width: number;
  rate: number;
  ra: number;
  dec: number;
}
export const meteorShowers: readonly Shower[] = [
  { name: 'Quadrantids', month: 0, day: 4, width: 8, rate: 80, ra: 230, dec: 49 },
  { name: 'Lyrids', month: 3, day: 22, width: 5, rate: 18, ra: 271, dec: 34 },
  { name: 'Eta Aquariids', month: 4, day: 6, width: 12, rate: 50, ra: 338, dec: -1 },
  { name: 'Perseids', month: 7, day: 12, width: 12, rate: 100, ra: 48, dec: 58 },
  { name: 'Orionids', month: 9, day: 21, width: 10, rate: 20, ra: 95, dec: 16 },
  { name: 'Leonids', month: 10, day: 17, width: 5, rate: 15, ra: 152, dec: 22 },
  { name: 'Geminids', month: 11, day: 14, width: 8, rate: 120, ra: 112, dec: 33 },
  { name: 'Ursids', month: 11, day: 22, width: 4, rate: 10, ra: 217, dec: 76 },
];
export function showerActivity(utcMs: number) {
  const year = new Date(utcMs).getUTCFullYear();
  let strongest: { shower: Shower; rate: number } | null = null;
  for (const shower of meteorShowers) {
    const distance = Math.min(
      ...[year - 1, year, year + 1].map((y) => Math.abs(utcMs - Date.UTC(y, shower.month, shower.day, 12)) / 86400000),
    );
    const weight = Math.max(0, 1 - distance / shower.width);
    const rate = shower.rate * weight * weight;
    if (rate > (strongest?.rate ?? 0)) strongest = { shower, rate };
  }
  return strongest;
}
function random(seed: number) {
  let value = seed | 0;
  return () => {
    value = Math.imul(value ^ (value >>> 16), 0x21f0aaad);
    value = Math.imul(value ^ (value >>> 15), 0x735a2d97);
    return ((value ^= value >>> 15) >>> 0) / 4294967296;
  };
}
export interface MeteorState {
  eventId: number;
  radiant: SkyVector;
  head: SkyVector;
  tail: SkyVector;
  brightness: number;
}
/** Deterministic simulated streaks, not predictions of individual real-world meteors. */
export function meteorAt(state: CelestialState, utcMs: number): MeteorState | null {
  const slot = Math.floor(utcMs / 10000);
  for (const index of [slot - 1, slot]) {
    const rand = random(index ^ 0x5a17c9);
    const start = index * 10000 + rand() * 10000;
    const age = (utcMs - start) / 1000;
    const duration = 0.55 + rand() * 0.55;
    if (age < 0 || age > duration) continue;
    const activity = showerActivity(start);
    const rate = 6 + (activity?.rate ?? 0);
    if (rand() > rate / 360) continue;
    const showerEvent = !!activity && rand() < activity.rate / rate;
    let radiant =
      showerEvent && activity
        ? {
            x: Math.cos((activity.shower.dec * Math.PI) / 180) * Math.cos((activity.shower.ra * Math.PI) / 180),
            y: Math.cos((activity.shower.dec * Math.PI) / 180) * Math.sin((activity.shower.ra * Math.PI) / 180),
            z: Math.sin((activity.shower.dec * Math.PI) / 180),
          }
        : normalized({ x: rand() - 0.5, y: rand() - 0.5, z: rand() - 0.5 });
    // Event geometry is Earth-centred: nearby captains see parallax, regardless of camera or cell boundaries.
    const lat = ((24 + rand() * 28) * Math.PI) / 180;
    const lon = ((-15 + rand() * 65) * Math.PI) / 180;
    const eventTime = MakeTime(new Date(start));
    const anchor = ObserverVector(eventTime, new Observer((lat * 180) / Math.PI, (lon * 180) / Math.PI, 100000), false);
    if (radiant.x * anchor.x + radiant.y * anchor.y + radiant.z * anchor.z <= 0) {
      if (showerEvent) continue;
      radiant = { x: -radiant.x, y: -radiant.y, z: -radiant.z };
    }
    const eye = ObserverVector(
      MakeTime(new Date(utcMs)),
      new Observer(state.observer.lat, state.observer.lon, 0),
      false,
    );
    const travel = ((age / duration - 0.5) * 55) / AU_KM;
    const length = 18 / AU_KM;
    const point = (distance: number) =>
      normalized(
        rotateSky(state.rotation, {
          x: anchor.x - eye.x - radiant.x * distance,
          y: anchor.y - eye.y - radiant.y * distance,
          z: anchor.z - eye.z - radiant.z * distance,
        }),
      );
    const head = point(travel),
      tail = point(travel - length);
    if (head.y < 0.015 || tail.y < 0.015) continue;
    const separation = Math.hypot(anchor.x - eye.x, anchor.y - eye.y, anchor.z - eye.z) * AU_KM;
    if (separation > 1800) continue;
    const horizonRadiant = rotateSky(state.rotation, radiant);
    if (horizonRadiant.y <= 0) continue;
    return {
      eventId: index,
      radiant: horizonRadiant,
      head,
      tail,
      brightness: Math.sin((Math.PI * age) / duration) * Math.min(1, 250 / separation),
    };
  }
  return null;
}
