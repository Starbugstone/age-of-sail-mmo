import type { Town } from './chart';
import { inSentence, phrase, watchNumber } from './dialogue';
import { fnv1a32, tavernSeaTip } from './fishing';
import { goodsById, profile } from './markets';
import { sunlight } from './sun';
import type { Clue } from './tradeIndex';

const good = (id: string) => inSentence(id, goodsById.get(id)!.name);
const outward: Record<string, string> = {
  grain: 'We ship grain by the sack. Keep it well clear of the bilge.',
  'olive-oil': 'You’ll hear the jars knock as we load our olive oil.',
  wine: 'A cooper does well here. We send out wine by the cask.',
  salt: 'We ship salt from this quay. A dry hold is worth its keep.',
  timber: 'Give the timber boats room. It takes a long sling to load a spar.',
  'fresh-fish': 'Our fresh fish goes out by the crate. The quicker the passage, the better.',
  'salted-fish': 'You can smell our outward cargo from here. Salted fish, barrel after barrel.',
};

function clueLine(clue: Clue, seed: number) {
  const cargo = good(clue.commodity);
  const port = clue.name;
  return clue.kind === 'sell'
    ? phrase(seed, [
        `“Try ${port} for a good price on ${cargo}.”`,
        `“Taking on ${cargo}? They bid high at ${port}.”`,
        `“The buyers in ${port} pay well for ${cargo}.”`,
        `“I’d carry ${cargo} to ${port}. You’ll hear some handsome offers.”`,
        `“Ask the crews bound for ${port} what they get for ${cargo}. A tidy sum, I hear.”`,
        `“For a good return on ${cargo}, look to ${port}.”`,
      ])
    : phrase(seed, [
        `“For cheap ${cargo}, try the stalls at ${port}.”`,
        `“I’d buy ${cargo} in ${port}. You’ll spend less there.”`,
        `“They ask very little for ${cargo} on the quay at ${port}.”`,
        `“Short of ${cargo}? You might find a bargain in ${port}.”`,
        `“Captains who count every coin put in at ${port} for ${cargo}.”`,
      ]);
}

export function tavernTalk(town: Town, clues: Clue[], at: number, visit: number) {
  const round = watchNumber(at) + visit;
  const seed = fnv1a32(town.id) + round;
  const traders = fnv1a32('traders/' + town.id) + round;
  const { supply, demand, makes } = profile(town);
  const sell = good(supply);
  const buy = good(demand);
  const local = makes.map(good).join(makes.includes('spices') ? ' as well as ' : ' and ');
  const night = sunlight(at, town.pos).elevationDeg < 0;
  const advice = phrase(seed, [
    `${outward[supply]} Brought ${buy}? Ask what they’ll pay before you unload.`,
    `${night ? 'Come closer to the lamp.' : 'Take a seat by the window.'} We send out ${sell} from ${town.name}. Get a bid for ${buy} before you land it.`,
    `The outward boats load ${sell}. If you’ve brought ${buy}, hear what our buyers offer before you open the hatches.`,
    `${night ? 'Still reckoning the day’s trade?' : 'Here to trade, Captain?'} We buy ${buy} and ship ${sell}. Settle on a price before you unload.`,
    `Ask round the quay before you land any ${buy}. That’s what we buy in ${town.name}. We send ${sell} the other way.`,
    town.rank === 4
      ? `Small quay, isn’t it? We still ship ${sell}. If you’re bringing us ${buy}, get a price before you unload.`
      : `Plenty of hands here know how to stow ${sell}. Brought ${buy}? Get the market’s offer before you unload.`,
  ]);
  const speciality =
    local &&
    phrase(fnv1a32('local/' + town.id) + round, [
      `We produce ${local} here. Look for a better price in a port that needs the cargo.`,
      `For ${local}, you’ve come to the source. Seek a port that wants the cargo and you may fetch more.`,
      `We’re known for ${local}. You can often do better selling where there’s demand.`,
    ]);
  return {
    advice: `“${advice}”`,
    speciality,
    // Use consecutive choices within a round of gossip, even if every lead is a sale.
    gossip: clues.map((clue, index) => ({ ...clue, text: clueLine(clue, traders + index) })),
    sea: tavernSeaTip(town.approach, at, visit),
  };
}
