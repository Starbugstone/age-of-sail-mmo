export function solarPosition(utcMs: number, latDeg: number, lonDeg: number): {
  elevationDeg: number;
  hour: number;
  x: number;
  y: number;
  z: number;
};
export function solarElevationDeg(utcMs: number, latDeg: number, lonDeg: number): number;
export function julianDayFromMs(utcMs: number): number;
export function sunTimes(date: string, latDeg: number, lonDeg: number): {
  sunriseMs: number | null;
  sunsetMs: number | null;
  solarNoonMs: number;
  polar: 'day' | 'night' | null;
};
