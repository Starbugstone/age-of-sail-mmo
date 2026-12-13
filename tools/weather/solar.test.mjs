// node --test tools/weather/
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FIXTURE, buildFixture, serialise } from "./solar-parity.mjs";
import { solarElevationDeg, sunTimes } from "./solar.mjs";

const MIN = 60_000;
const utc = (iso) => Date.parse(iso);

test("the committed solar parity fixture matches the generator", () => {
  assert.equal(readFileSync(FIXTURE, "utf8"), serialise(buildFixture()));
});

test("Athens on the June solstice matches published times within 3 minutes", () => {
  // Published almanac times for Athens: sunrise 06:02, sunset 20:51 EEST (UTC+3).
  const t = sunTimes("2026-06-21", 37.98, 23.73);
  assert.equal(t.polar, null);
  assert.ok(
    Math.abs(t.sunriseMs - utc("2026-06-21T03:02:00Z")) < 3 * MIN,
    new Date(t.sunriseMs).toISOString(),
  );
  assert.ok(
    Math.abs(t.sunsetMs - utc("2026-06-21T17:51:00Z")) < 3 * MIN,
    new Date(t.sunsetMs).toISOString(),
  );
});

test("equinox days across the Mediterranean last a little over 12 hours", () => {
  // Refraction and the solar disc add about 7-9 minutes at these latitudes.
  for (const [lat, lon] of [
    [31.2, 29.9],
    [38.6, 19.3],
    [45.43, 12.34],
  ]) {
    const t = sunTimes("2026-03-20", lat, lon);
    const minutes = (t.sunsetMs - t.sunriseMs) / MIN;
    assert.ok(minutes > 724 && minutes < 733, `${lat},${lon}: ${minutes} min`);
  }
});

test("noon elevation on the June solstice is 90 - latitude + 23.44 degrees", () => {
  const t = sunTimes("2026-06-21", 38.6, 19.3);
  const elevation = solarElevationDeg(t.solarNoonMs, 38.6, 19.3);
  assert.ok(Math.abs(elevation - (90 - 38.6 + 23.44)) < 0.3, String(elevation));
});

test("polar day and night have no sunrise or sunset", () => {
  assert.deepEqual(
    { ...sunTimes("2026-06-21", 69.65, 18.96), solarNoonMs: 0 },
    { sunriseMs: null, sunsetMs: null, solarNoonMs: 0, polar: "day" },
  );
  assert.equal(sunTimes("2026-12-21", 69.65, 18.96).polar, "night");
});

test("the sun's centre sits just below the horizon at sunrise and sunset", () => {
  // Geometric elevation is -0.833 deg there; NOAA's low-altitude refraction lifts it to about -0.44.
  const t = sunTimes("2026-12-13", 38.6, 19.3);
  for (const ms of [t.sunriseMs, t.sunsetMs]) {
    const elevation = solarElevationDeg(ms, 38.6, 19.3);
    assert.ok(elevation > -0.6 && elevation < -0.3, String(elevation));
  }
});

test("a malformed date is refused", () => {
  assert.throws(() => sunTimes("2026-6-1", 38, 19), /Bad date/);
});
