import { test } from "node:test";
import assert from "node:assert/strict";
import { goods, papers, worth } from "./commission-cargo.mjs";
import { DAYS, filled, PORT_S } from "./company-balance.mjs";

test("the way home from a sight takes its time", () => {
  const home = papers.filter((p) => p.sight && p.homeward);
  assert.ok(home.length > 5, String(home.length));
  for (const { offer, bare } of home)
    // Out and back, and no ship makes 90 km an hour.
    assert.ok(bare.seconds > PORT_S + 80 * offer.km * 0.6, offer.work);
});

test("the goods a paper asks for are bought first, take room and leave the rest to trade", () => {
  const sales = papers.filter(({ offer }) => offer.good);
  assert.ok(sales.length > 5, String(sales.length));
  for (const { offer } of sales) {
    const { from, to, aboard, kg } = goods(offer);
    const hold = (purse, room) =>
      filled(
        { crew: [], forks: {}, xp: {}, traits: [] },
        from,
        to,
        purse,
        0,
        DAYS[0],
        { ...aboard, kg: room },
      );
    assert.equal(hold(0, 0).kg, kg, "they come aboard whatever they earn");
    assert.equal(hold(300_000, 1e9).kg, kg, "a full hold takes nothing else");
    assert.ok(hold(300_000, 0).kg >= kg);
  }
});

test("a commission is paid on top of a cargo and never instead of one", () => {
  assert.ok(worth.bare < worth.ordinary / 2, "an empty hold");
  assert.ok(worth.alone < worth.ordinary / 2, "the best paper, an empty hold");
  assert.ok(worth.both < worth.ordinary, "any paper, whatever its way");
  assert.ok(worth.both > worth.cargo + 5, "the same passages without the pay");
});

test("a trader who picks the papers that lie on the way earns more, within bounds", () => {
  assert.ok(worth.taken > 0.4 && worth.taken < 0.9, String(worth.taken));
  assert.ok(worth.choosing > 1.05 * worth.unpaid);
  assert.ok(worth.choosing < (4 / 3) * worth.unpaid);
});
