import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadSchedule } from "./load-schedule.mjs";
test("the shared limb hash reproduces the original effectiveWind vectors", async () => {
  const { effectiveWind } = await loadSchedule(
    "/packages/sailing-model/src/gusts.ts",
  );
  const vectors = JSON.parse(
    readFileSync(
      new URL("../../shared/data/wildlife/parity.json", import.meta.url),
    ),
  );
  const snapshot = {
    regionId: "lab-region",
    revision: 12,
    waveSeed: 17491,
    seaState: "rough",
    wind: { fromRad: 0, speedMs: 12 },
    effectiveAtMs: 0,
  };
  for (const { utc, gust } of vectors.gusts)
    assert.equal(effectiveWind(snapshot, utc).gust, gust);
});
