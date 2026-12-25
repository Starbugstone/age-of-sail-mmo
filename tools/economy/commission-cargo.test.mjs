import { test } from "node:test";
import assert from "node:assert/strict";
import { worth } from "./commission-cargo.mjs";

test("a commission is paid on top of a cargo and never instead of one", () => {
  assert.ok(worth.bare < worth.ordinary / 2, "an empty hold");
  assert.ok(worth.both < worth.ordinary, "any paper, whatever its way");
  assert.ok(worth.both > worth.cargo + 5, "the same passages without the pay");
});

test("a trader who picks the papers that lie on the way earns more, within bounds", () => {
  assert.ok(worth.taken > 0.4 && worth.taken < 0.9, String(worth.taken));
  assert.ok(worth.choosing > 1.2 * worth.unpaid);
  assert.ok(worth.choosing < 1.6 * worth.unpaid);
});
