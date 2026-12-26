// What officers earn and cost a captain (docs/ships-company.md#balance).
// Run with `node tools/economy/company-balance.mjs` (frontend dependencies installed). It plays three
// styles with the game's own rules for prices, passages, catches, wages and shares: a trader between
// large ports, a fisher off small harbours and an explorer who provisions outposts. Deterministic: every
// passage is timed in the same breeze from eight directions. Tuning only, before tolls from other captains.
import { pathToFileURL } from "node:url";
import { loadSchedule } from "../wildlife/load-schedule.mjs";

const src = "/apps/ocean-lab/src/atlas/";
const load = (file) => loadSchedule(src + file);
const rules = await load("company/companyRules.ts");
const markets = await load("markets.ts");
const { arrivalTimes } = await load("arrival.ts");
const stations = await load("outposts.ts");
const { towns } = await load("directory.ts");
const { pairs } = await load("armament.ts");
const { cargoGoods, lineAt, quote, trade } = markets;
const HOLD = markets.cargoCapacityKg;
const NMI = 1852;
const goods = new Map(cargoGoods.map((g) => [g.id, g]));
export const away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
/** Assumptions a player's habits decide, not the rules. */
export const PORT_S = 180; // selling, buying and casting off
export const NET_S = 390; // soak and cooldown
export const NETS = [3, 5, 6, 7, 9]; // crates, before the fisher lands the catch
const TOLL = { minor: 6_000, everyS: 10 * 3600 }; // one demand in ten hours under way
const FINDS_PER_100_NMI = 1.5; // places and creatures close enough to log on an unplanned coast

/** Seconds under way, averaged over eight winds. Straight lines: the same detours cost every crew the same. */
function sail(metres, loadFraction, hands) {
  const winds = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);
  const ship = {
    pos: { x: 0, z: 0 },
    speed: 0,
    headingRad: 0,
    windSpeedMs: 7,
    seaState: "breeze",
    loadFraction,
  };
  const once = (windFromRad) =>
    arrivalTimes(
      { ...ship, windFromRad, hands },
      [{ x: 0, z: metres }],
      undefined,
    )[0];
  return winds.reduce((sum, w) => sum + once(w), 0) / winds.length;
}

const crewOf = (ids, fork) => {
  let c = ids.reduce(
    (all, id) => rules.hire(all, id, towns[0].id, 0),
    rules.emptyCompany,
  );
  if (fork !== undefined)
    for (const id of ids) {
      const xp = { ...c.xp, [id]: rules.officerById.get(id).levels[1] };
      c = rules.specialise({ ...c, xp }, id, fork);
    }
  return c;
};

/** One leg: what it takes and what the officers ask for it. Guns weigh, so the gunner's pair does too. */
export function leg(c, metres, cargoKg, guns) {
  const load =
    Math.max(0, cargoKg + rules.spaceKg(c) + guns * pairs[0].massKg) / HOLD;
  const seconds = sail(
    metres,
    Math.min(1, load),
    rules.handsOf(c, Math.round(1000 * load)),
  );
  const toll = rules.skill(c, "gunner")?.toll ?? 0;
  const demand = (TOLL.minor * seconds) / TOLL.everyS;
  return {
    seconds,
    wages: rules.wages(c, metres, true),
    toll: demand * (1 - (guns ? toll / 100 : 0)),
  };
}
export const mean = (rows) => {
  const seconds = rows.reduce((s, r) => s + r.seconds, 0);
  const minor = rows.reduce((s, r) => s + r.minor, 0);
  const finds = rows.reduce((s, r) => s + (r.finds ?? 0), 0);
  return { perHour: (minor * 36) / seconds, finds: (finds * 3600) / seconds };
};

/**
 * A hold filled for one passage, dearest cargo by weight first, haggling included. `aboard` is what has to
 * be there whatever it earns: units of one good to sell at the end, and room kept for a catch.
 */
export function filled(c, from, to, purse, guns, tick, aboard = {}) {
  const lots = [];
  const all = { profit: 0, total: 0, kg: 0 };
  let room =
    HOLD - rules.spaceKg(c) - guns * pairs[0].massKg - (aboard.kg ?? 0);
  let silver = purse;
  for (const { id, unitMassKg } of cargoGoods) {
    if (!listed(from, id) || !listed(to, id)) continue;
    const [a, b] = [from, to].map((t) => ({
      ...lineAt(t, id, tick),
      haggle: rules.haggleAt(c, guns, t.rank),
    }));
    const must = id === aboard.good ? aboard.units : 0;
    const asked = { cost: 0, total: 0 };
    if (must) {
      asked.cost = quote(a, a.target, "buy", must);
      asked.total = quote(b, b.target, "sell", must);
      room -= must * unitMassKg;
      silver -= asked.cost;
      all.kg += must * unitMassKg;
      all.profit += asked.total - asked.cost;
      all.total += asked.total;
    }
    let best = { units: 0, profit: 0, cost: 0, total: 0 };
    for (let units = must + 1; units <= Math.min(a.target, b.target); units++) {
      const buy = quote(a, a.target, "buy", units);
      const sell = quote(b, b.target, "sell", units);
      if (buy === null || sell === null) break;
      const [cost, total] = [buy - asked.cost, sell - asked.total];
      if (total - cost > best.profit)
        best = { units: units - must, profit: total - cost, cost, total };
    }
    if (best.units) lots.push({ ...best, kg: best.units * unitMassKg });
  }
  for (const l of lots.toSorted((x, y) => y.profit / y.kg - x.profit / x.kg)) {
    const part = Math.min(1, room / l.kg, silver / l.cost);
    if (part <= 0) break;
    room -= part * l.kg;
    silver -= part * l.cost;
    all.kg += part * l.kg;
    all.profit += Math.floor(part * l.profit);
    all.total += Math.floor(part * l.total);
  }
  return all;
}
const listed = (t, good) => {
  const { staples, makes, wants } = trade(t.id);
  return staples.includes(good) || makes.includes(good) || wants.includes(good);
};
export const DAYS = [3, 13, 23, 33].map((day) =>
  Math.floor(Date.UTC(2026, 11, 1 + day) / 1000 / 1800),
);
/**
 * From a port to one of the four nearest markets, picked by standing prices and sold at the day's own,
 * shortages and gluts included. Each letter the supercargo reads shows what one of them pays today. A
 * trader learns where the money is, so the better half of the ports counts.
 */
function trader(starts, buyers, purse) {
  const from = towns.filter(starts);
  const sample = from
    .filter((_, i) => i % Math.ceil(from.length / 16) === 0)
    .map((port) => ({
      port,
      near: towns
        .filter((t) => buyers(t) && away(t.pos, port.pos) > 20 * NMI)
        .toSorted((a, b) => away(a.pos, port.pos) - away(b.pos, port.pos))
        .slice(0, 4),
    }));
  const trip = (c, guns, port, to, tick) => {
    const { profit, total, kg } = filled(c, port, to, purse, guns, tick);
    const { seconds, wages, toll } = leg(c, away(port.pos, to.pos), kg, guns);
    const share = rules.worked(
      c,
      "market",
      { side: "sell", total, profit },
      to.rank,
    ).owed;
    return { seconds: seconds + PORT_S, minor: profit - share - wages - toll };
  };
  const rate = (t) => t.minor / t.seconds;
  const passages = (c, guns, { port, near }) => {
    const usual = near.map((to) => trip(c, guns, port, to, 0));
    return DAYS.map((tick, day) => {
      const real = near.map((to) => trip(c, guns, port, to, tick));
      const letters = rules.skill(c, "supercargo")?.letters ?? 0;
      const known = (i) => (i - day + 4 * DAYS.length) % 4 < letters;
      const worth = near.map((_, i) => rate(known(i) ? real[i] : usual[i]));
      return real[worth.indexOf(Math.max(...worth))];
    });
  };
  const usually = (start) =>
    mean(passages(rules.emptyCompany, 0, start)).perHour;
  const best = sample
    .map((start) => ({ start, perHour: usually(start) }))
    .toSorted((a, b) => b.perHour - a.perHour)
    .slice(0, Math.ceil(sample.length / 2));
  return (c, guns) =>
    mean(best.flatMap(({ start }) => passages(c, guns, start)));
}
/** Out to a ground, a morning's nets and home to sell the lot in a small harbour. */
function fisher() {
  const homes = towns
    .filter((t) => t.rank === 3 && lineAt(t, "fresh-fish", 0))
    .filter((_, i) => i % 20 === 0);
  return (c, guns) =>
    mean(
      homes.map((home) => {
        const nets = NETS.map((units) => rules.haul(c, units));
        const units = nets.reduce((a, b) => a + b, 0);
        const shares = nets.reduce(
          (all, n) =>
            rules.worked(all, "fishing", { side: "haul", units: n }, 0),
          c,
        ).owed;
        const line = {
          ...lineAt(home, "fresh-fish", 0),
          haggle: rules.haggleAt(c, guns, home.rank),
        };
        const total =
          quote(line, Math.floor(line.target / 2), "sell", units) ?? 0;
        const share = rules.worked(
          c,
          "market",
          { side: "sell", total, profit: total },
          home.rank,
        ).owed;
        const out = leg(c, 6 * NMI, 0, guns);
        const back = leg(
          c,
          6 * NMI,
          units * goods.get("fresh-fish").unitMassKg,
          guns,
        );
        // A short trip home is no new port. Wages wait for the next one, and are counted here.
        const wages = rules.wages(c, 12 * NMI, true);
        return {
          seconds: out.seconds + back.seconds + NETS.length * NET_S + PORT_S,
          minor: total - shares - share - wages - out.toll - back.toll,
        };
      }),
    );
}
/** Provisions for a fort or a light far from the lanes, and whatever is seen on the way. */
function explorer() {
  const open = stations.outposts.filter((o) => !o.closed);
  const calls = open.map((o) => {
    const port = towns
      .filter((t) => t.rank <= 2)
      .toSorted((a, b) => away(a.pos, o.pos) - away(b.pos, o.pos))[0];
    return { o, port, metres: away(port.pos, o.pos) };
  });
  return (c, guns) =>
    mean(
      calls.map(({ o, port, metres }) => {
        let minor = 0;
        let kg = 0;
        for (const [good, line] of Object.entries(stations.outpostLines(o))) {
          if (!trade(port.id).staples.includes(good)) continue;
          const a = {
            ...lineAt(port, good, 0),
            haggle: rules.haggleAt(c, guns, port.rank),
          };
          const stock = stations.leanStock(o, good, line);
          let best = { profit: 0, units: 0, total: 0 };
          for (
            let units = 1;
            units <= Math.min(a.target, 2 * line.target - stock);
            units++
          ) {
            const cost = quote(a, a.target, "buy", units);
            const total = quote(
              { ...line, haggle: rules.haggleOffshore(c, guns) },
              stock,
              "sell",
              units,
            );
            if (cost === null || total === null) break;
            if (total - cost > best.profit)
              best = { profit: total - cost, units, total };
          }
          minor += best.profit - rules.worked(c, "outpost", best, 0).owed;
          kg += best.units * goods.get(good).unitMassKg;
        }
        const out = leg(c, metres, kg, guns);
        const back = leg(c, metres, 0, guns);
        const seconds = out.seconds + back.seconds + 2 * PORT_S;
        // Two finds in three are places. Half the hours are light, and a naturalist needs the ship slowed.
        const places = rules.skill(c, "cartographer");
        const creatures = rules.skill(c, "naturalist");
        const more =
          1 +
          ((2 / 3) * (places?.places ?? 0) * (places?.byDay ? 0.6 : 1) +
            (creatures?.creatures ?? 0) / 3) /
            100;
        const finds = ((FINDS_PER_100_NMI * 2 * metres) / NMI / 100) * more;
        return {
          seconds,
          minor: minor - out.wages - back.wages - out.toll - back.toll,
          finds,
        };
      }),
    );
}

export const styles = {
  Trader: trader(
    (t) => t.rank <= 2,
    (t) => t.rank <= 2,
    300_000,
  ),
  "Small-port trader": trader(
    (t) => t.rank >= 2,
    (t) => t.rank >= 3,
    300_000,
  ),
  Fisher: fisher(),
  Explorer: explorer(),
};
export const crews = {
  Trader: ["pilot", "boatswain", "supercargo", "gunner"],
  "Small-port trader": ["pilot", "smuggler", "chaplain", "cook"],
  Fisher: ["fisher", "chaplain", "cook"],
  Explorer: ["surgeon", "cartographer", "naturalist", "cook"],
};
/** Guns only when an officer wants them: the gunner's one pair. */
export const income = (style, ids, fork) =>
  styles[style](crewOf(ids, fork), ids.includes("gunner") ? 1 : 0);
export const ids = rules.officers.map((o) => o.id);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const silver = (minor) => minor.toFixed(1);
  const names = Object.keys(styles);
  const alone = Object.fromEntries(names.map((s) => [s, income(s, [])]));
  console.log(
    "| Officer alone | " + names.join(" | ") + " | Finds an hour (explorer) |",
  );
  console.log("| --- |" + " ---: |".repeat(names.length + 1));
  console.log(
    `| Nobody | ${names.map((s) => silver(alone[s].perHour) + " silver/h").join(" | ")} | ${alone.Explorer.finds.toFixed(2)} |`,
  );
  for (const id of ids) {
    const row = names.map((s) => income(s, [id]));
    const cells = row.map(({ perHour }, i) => {
      const change = perHour - alone[names[i]].perHour;
      return `${change < 0 ? "−" : "+"}${Math.abs(change).toFixed(1)}`;
    });
    console.log(
      `| ${rules.officerById.get(id).post} | ${cells.join(" | ")} | ${row.at(-1).finds.toFixed(2)} |`,
    );
  }
  console.log(
    "\n| Style and crew | Nobody | New crew | First speciality | Second speciality |",
  );
  console.log("| --- | ---: | ---: | ---: | ---: |");
  for (const s of names) {
    const cell = (r) => silver(r.perHour);
    const who = crews[s]
      .map((id) => rules.officerById.get(id).post.toLowerCase())
      .join(", ");
    console.log(
      `| ${s}: ${who} | ${silver(alone[s].perHour)} | ${[undefined, 0, 1].map((f) => cell(income(s, crews[s], f))).join(" | ")} |`,
    );
  }
}
