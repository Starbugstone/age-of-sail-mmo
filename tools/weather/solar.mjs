// NOAA solar position and sunrise/sunset, after the NOAA Global Monitoring Laboratory solar
// calculator (gml.noaa.gov/grad/solcalc, main.js) and Meeus, "Astronomical Algorithms".
// Longitude is positive east. Every time is UTC. backend/src/Weather/Solar.php is a line-by-line
// port; shared/data/ocean/solar-parity.json pins the two together.

const rad = (deg) => (deg * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const MS_PER_DAY = 86_400_000;
const UNIX_EPOCH_JD = 2440587.5;
// Geometric zenith of the upper limb at sunrise/sunset, including standard refraction.
const SUNRISE_ZENITH_DEG = 90.833;

export const julianDayFromMs = (utcMs) => utcMs / MS_PER_DAY + UNIX_EPOCH_JD;
const julianCentury = (jd) => (jd - 2451545.0) / 36525.0;

function geomMeanLongSun(t) {
  let l0 = 280.46646 + t * (36000.76983 + t * 0.0003032);
  l0 %= 360;
  return l0 < 0 ? l0 + 360 : l0;
}
const geomMeanAnomalySun = (t) => 357.52911 + t * (35999.05029 - 0.0001537 * t);
const eccentricityEarthOrbit = (t) =>
  0.016708634 - t * (0.000042037 + 0.0000001267 * t);

function sunEqOfCenter(t) {
  const m = rad(geomMeanAnomalySun(t));
  return (
    Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m) * 0.000289
  );
}

function sunApparentLong(t) {
  const trueLong = geomMeanLongSun(t) + sunEqOfCenter(t);
  const omega = 125.04 - 1934.136 * t;
  return trueLong - 0.00569 - 0.00478 * Math.sin(rad(omega));
}

function obliquityCorrection(t) {
  const seconds = 21.448 - t * (46.815 + t * (0.00059 - t * 0.001813));
  const e0 = 23 + (26 + seconds / 60) / 60;
  const omega = 125.04 - 1934.136 * t;
  return e0 + 0.00256 * Math.cos(rad(omega));
}

function sunDeclination(t) {
  return deg(
    Math.asin(
      Math.sin(rad(obliquityCorrection(t))) * Math.sin(rad(sunApparentLong(t))),
    ),
  );
}

/** Equation of time in minutes. */
function equationOfTime(t) {
  const epsilon = obliquityCorrection(t);
  const l0 = rad(geomMeanLongSun(t));
  const e = eccentricityEarthOrbit(t);
  const m = rad(geomMeanAnomalySun(t));
  let y = Math.tan(rad(epsilon) / 2);
  y *= y;
  const eTime =
    y * Math.sin(2 * l0) -
    2 * e * Math.sin(m) +
    4 * e * y * Math.sin(m) * Math.cos(2 * l0) -
    0.5 * y * y * Math.sin(4 * l0) -
    1.25 * e * e * Math.sin(2 * m);
  return deg(eTime) * 4;
}

/** Cosine of the sunrise hour angle; outside [-1, 1] the sun does not cross the horizon. */
function sunriseHourAngleCos(latDeg, declDeg) {
  const lat = rad(latDeg);
  const decl = rad(declDeg);
  return (
    Math.cos(rad(SUNRISE_ZENITH_DEG)) / (Math.cos(lat) * Math.cos(decl)) -
    Math.tan(lat) * Math.tan(decl)
  );
}

/** Minutes after 00:00 UTC of the day whose Julian day is jd, or a polar marker. */
function riseSetMinutes(rise, jd, latDeg, lonDeg) {
  const t = julianCentury(jd);
  const cosHa = sunriseHourAngleCos(latDeg, sunDeclination(t));
  if (cosHa > 1) return "night";
  if (cosHa < -1) return "day";
  const ha = deg(Math.acos(cosHa)) * (rise ? 1 : -1);
  return 720 - 4 * (lonDeg + ha) - equationOfTime(t);
}

function riseSet(rise, dayJd, latDeg, lonDeg) {
  const first = riseSetMinutes(rise, dayJd, latDeg, lonDeg);
  if (typeof first === "string") return first;
  // One refinement at the estimated instant, as NOAA does.
  return riseSetMinutes(rise, dayJd + first / 1440, latDeg, lonDeg);
}

function solarNoonMinutes(dayJd, lonDeg) {
  const first =
    720 - 4 * lonDeg - equationOfTime(julianCentury(dayJd - lonDeg / 360));
  return 720 - 4 * lonDeg - equationOfTime(julianCentury(dayJd + first / 1440));
}

/**
 * Sunrise, sunset and solar noon for a calendar date (YYYY-MM-DD, taken as the UTC day) at a
 * point. Times are UTC milliseconds rounded to the millisecond. `polar` is null on a normal day,
 * "day" when the sun stays up and "night" when it stays down; sunrise and sunset are then null.
 */
export function sunTimes(date, latDeg, lonDeg) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Bad date ${date}`);
  const midnightMs = Date.parse(`${date}T00:00:00Z`);
  const dayJd = julianDayFromMs(midnightMs);
  const toMs = (minutes) => Math.round(midnightMs + minutes * 60_000);
  const solarNoonMs = toMs(solarNoonMinutes(dayJd, lonDeg));
  const rise = riseSet(true, dayJd, latDeg, lonDeg);
  const set = riseSet(false, dayJd, latDeg, lonDeg);
  if (typeof rise === "string" || typeof set === "string") {
    const polar = typeof rise === "string" ? rise : set;
    return { sunriseMs: null, sunsetMs: null, solarNoonMs, polar };
  }
  return {
    sunriseMs: toMs(rise),
    sunsetMs: toMs(set),
    solarNoonMs,
    polar: null,
  };
}

/** Apparent solar elevation in degrees (with NOAA's refraction correction) at a UTC instant. */
export function solarElevationDeg(utcMs, latDeg, lonDeg) {
  return solarPosition(utcMs, latDeg, lonDeg).elevationDeg;
}

/** Direction in chart axes (east, up, north) and apparent local solar hour. */
export function solarPosition(utcMs, latDeg, lonDeg) {
  const t = julianCentury(julianDayFromMs(utcMs));
  const eqTime = equationOfTime(t);
  const decl = rad(sunDeclination(t));
  const minutesOfDay =
    (((utcMs % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY) / 60_000;
  let trueSolarTime = (minutesOfDay + eqTime + 4 * lonDeg) % 1440;
  if (trueSolarTime < 0) trueSolarTime += 1440;
  let hourAngle = trueSolarTime / 4 - 180;
  if (hourAngle < -180) hourAngle += 360;
  const lat = rad(latDeg);
  let cosZenith =
    Math.sin(lat) * Math.sin(decl) +
    Math.cos(lat) * Math.cos(decl) * Math.cos(rad(hourAngle));
  cosZenith = Math.min(1, Math.max(-1, cosZenith));
  const elevation = 90 - deg(Math.acos(cosZenith));
  const elevationDeg = elevation + refractionDeg(elevation);
  const east = -Math.cos(decl) * Math.sin(rad(hourAngle));
  const north = Math.cos(lat) * Math.sin(decl) -
    Math.sin(lat) * Math.cos(decl) * Math.cos(rad(hourAngle));
  const azimuth = Math.atan2(east, north);
  const horizontal = Math.cos(rad(elevationDeg));
  return {
    elevationDeg, hour: trueSolarTime / 60,
    x: horizontal * Math.sin(azimuth),
    y: Math.sin(rad(elevationDeg)),
    z: horizontal * Math.cos(azimuth),
  };
}

function refractionDeg(elevation) {
  if (elevation > 85) return 0;
  const te = Math.tan(rad(elevation));
  let arcsec;
  if (elevation > 5) arcsec = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
  else if (elevation > -0.575)
    arcsec =
      1735 +
      elevation *
        (-518.2 +
          elevation * (103.4 + elevation * (-12.79 + elevation * 0.711)));
  else arcsec = -20.774 / te;
  return arcsec / 3600;
}
