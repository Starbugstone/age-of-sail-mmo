// What a commission is worth to a captain who also trades (docs/commissions.md#the-silver).
// Run with `node tools/economy/commission-cargo.mjs` (frontend dependencies installed). It takes the papers on
// the boards of the ports the trader of company-balance.mjs works from, sails each one with an empty hold and
// with the best cargo for the same passages, and lets that trader choose between a paper and an ordinary run.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { loadSchedule } from "../wildlife/load-schedule.mjs";
import {
  away,
  DAYS,
  filled,
  leg,
  mean,
  NET_S,
  NETS,
  PORT_S,
} from "./company-balance.mjs";

const src = "/apps/ocean-lab/src/atlas/";
const load = (file) => loadSchedule(src + file);
const { offersAt } = await load("calling/boards.ts");
const calling = await load("calling/callingRules.ts");
const { emptyCompany } = await load("company/companyRules.ts");
const { pointsOfInterest } = await load("pointsOfInterest.ts");
const { towns } = await load("directory.ts");
const { goodsById } = await load("markets.ts");
const sea = JSON.parse(
  readFileSync(
    new URL("../../shared/data/captain/callings/seaways.json", import.meta.url),
    "utf8",
  ),
);
const NMI = 1852;
const PURSE = 300_000;
const town = new Map(towns.map((t) => [t.id, t]));
const place = new Map(pointsOfInterest.map((p) => [p.id, p]));
const spot = (id) =>
  town.get(id)?.pos ?? place.get(id).pos ?? place.get(id).approach;
const crates = NETS.reduce((a, b) => a + b, 0) / NETS.length;

/** Coming alongside a passing ship and back on course. */
const HAIL_S = 120;
const massOf = (good) => goodsById.get(good).unitMassKg;

/** From one market to the next, by way of the places between them. With `trade`, the purse buys the best cargo. */
function passage(from, to, metres, tick, trade, aboard = {}) {
  const { profit, kg } =
    trade || aboard.good
      ? filled(emptyCompany, from, to, trade ? PURSE : 0, 0, tick, aboard)
      : { profit: 0, kg: 0 };
  const { seconds, toll } = leg(emptyCompany, metres, kg + (aboard.kg ?? 0), 0);
  return { seconds: seconds + PORT_S, minor: profit - toll };
}
/** What a paper that ends in a sale puts aboard, and between which markets. */
export function goods(offer) {
  const units = calling.needed(offer, "sell");
  return {
    from: town.get(offer.home),
    to: town.get(offer.there),
    aboard: { good: offer.good, units },
    kg: units * massOf(offer.good),
  };
}
/**
 * A paper sailed to one of its ends, without its pay. The goods it asks for are bought first and the room
 * for its catch is kept. What the catch sells for is not counted.
 */
function sailed(offer, end, tick, trade) {
  const legs = calling.legsOf(offer);
  const needs = (l) => (legs.includes(l) ? calling.needed(offer, l) : 0);
  const stops = legs
    .flatMap((l) =>
      l === "catch" || l === "hail"
        ? []
        : [l === "near" ? offer.near : offer.there],
    )
    .concat(calling.portOf(offer, end));
  const all = {
    seconds:
      Math.ceil(needs("catch") / crates) * NET_S + needs("hail") * HAIL_S,
    minor: 0,
  };
  const kg = needs("catch") * massOf("fresh-fish");
  let [market, here, metres] = [offer.home, offer.home, 0];
  for (const next of stops) {
    if (next === here) continue;
    metres += away(spot(here), spot(next));
    here = next;
    if (!town.has(next)) continue;
    const sold = offer.good && next === offer.there ? goods(offer).aboard : {};
    const p = passage(town.get(market), town.get(next), metres, tick, trade, {
      kg,
      ...sold,
    });
    all.seconds += p.seconds;
    all.minor += p.minor;
    [market, metres] = [next, 0];
  }
  return all;
}

const rate = (r) => (r.minor * 36) / r.seconds;
const starts = towns.filter((t) => t.rank <= 2);
/** The ports of the trader in company-balance.mjs, with the run an ordinary day offers there. */
const homes = starts
  .filter((_, i) => i % Math.ceil(starts.length / 16) === 0)
  .map((port) => {
    const near = starts
      .filter((t) => away(t.pos, port.pos) > 20 * NMI)
      .toSorted((a, b) => away(a.pos, port.pos) - away(b.pos, port.pos))
      .slice(0, 4);
    const run = (to, tick) =>
      passage(port, to, away(port.pos, to.pos), tick, true);
    const usual = near.toSorted((a, b) => rate(run(b, 0)) - rate(run(a, 0)))[0];
    return { port, run: (tick) => run(usual, tick) };
  })
  .toSorted((a, b) => rate(b.run(0)) - rate(a.run(0)))
  .slice(0, 8);

const visits = homes.flatMap(({ port, run }) =>
  DAYS.map((tick) => {
    const offers = offersAt(
      sea,
      (id) => town.get(id)?.rank ?? 0,
      null,
      port,
      tick * 1_800_000,
    );
    const papers = offers.flatMap((o) =>
      [0, 1].map((end) => {
        const minor = calling.payFor(o, end, calling.emptyRecord);
        const [bare, laden] = [false, true].map((cargo) =>
          sailed(o, end, tick, cargo),
        );
        const paid = (r) => ({ ...r, minor: r.minor + minor });
        return {
          offer: o,
          sight: calling.legsOf(o).includes("sight"),
          homeward: calling.portOf(o, end) === o.home,
          span: o.span,
          bare: paid(bare),
          cargo: laden,
          both: paid(laden),
        };
      }),
    );
    return { run: run(tick), papers };
  }),
);
const best = (rows) => rows.reduce((a, b) => (rate(b) > rate(a) ? b : a));
export const papers = visits.flatMap((v) => v.papers);
const picked = visits.map((v) => best([v.run, ...v.papers.map((p) => p.both)]));
export const worth = {
  ordinary: mean(visits.map((v) => v.run)).perHour,
  bare: mean(papers.map((p) => p.bare)).perHour,
  cargo: mean(papers.map((p) => p.cargo)).perHour,
  both: mean(papers.map((p) => p.both)).perHour,
  /** The best paper of the board at every call, with nothing else aboard. */
  alone: mean(visits.map((v) => best(v.papers.map((p) => p.bare)))).perHour,
  /** A career of papers: the best of the board at every call, with a cargo, and no ordinary run. */
  career: mean(visits.map((v) => best(v.papers.map((p) => p.both)))).perHour,
  /** The trader who takes a paper only where it beats the ordinary run, and how often that is. */
  choosing: mean(picked).perHour,
  /** The same choice without the pay: what those passages are worth as trade alone. */
  unpaid: mean(
    visits.map((v) => best([v.run, ...v.papers.map((p) => p.cargo)])),
  ).perHour,
  taken: picked.filter((p, i) => p !== visits[i].run).length / visits.length,
  spans: Object.fromEntries(
    calling.spans.map(({ id }) => {
      const own = papers.filter((p) => p.span === id);
      return [
        id,
        ["bare", "cargo", "both"].map(
          (k) => mean(own.map((p) => p[k])).perHour,
        ),
      ];
    }),
  ),
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(worth);
