import { test } from "node:test";
import assert from "node:assert/strict";
import { crews, ids, income, styles } from "./company-balance.mjs";

const names = Object.keys(styles);
const nobody = Object.fromEntries(names.map((s) => [s, income(s, []).perHour]));
const gain = Object.fromEntries(
  ids.map((id) => [
    id,
    Object.fromEntries(
      names.map((s) => [s, income(s, [id]).perHour - nobody[s]]),
    ),
  ]),
);

test("no officer pays in every style, and nobody is worth a fortune", () => {
  for (const id of ids.filter((i) => i !== "gunner")) {
    assert.ok(
      names.some((s) => gain[id][s] < 0),
      id + " should cost somebody something",
    );
    for (const s of names)
      assert.ok(
        gain[id][s] < 0.1 * nobody.Trader,
        `${id} earns a ${s} ${gain[id][s].toFixed(0)} soldi`,
      );
  }
  // Fewer tolls help everyone a little. Her price is the hold her gun fills and the officers who hate it.
  assert.ok(names.every((s) => gain.gunner[s] < 0.02 * nobody.Trader));
});

test("a trader, a fisher and an explorer want different officers", () => {
  const best = names.map(
    (s) => ids.toSorted((a, b) => gain[b][s] - gain[a][s])[0],
  );
  assert.ok(new Set(best).size >= 3, best.join(", "));
  const finds = (id) => income("Explorer", [id]).finds;
  assert.ok(
    finds("cartographer") > 1.15 * finds("cook") &&
      finds("naturalist") > 1.15 * finds("cook"),
  );
});

test("a crew chosen for its style keeps the income within a tenth of a trader’s, before and after specialising", () => {
  for (const s of names)
    for (const fork of [undefined, 0, 1]) {
      const change = income(s, crews[s], fork).perHour - nobody[s];
      assert.ok(
        change > -0.1 * nobody.Trader && change < 0.15 * nobody.Trader,
        `${s} ${fork}: ${change.toFixed(0)} soldi`,
      );
    }
});
