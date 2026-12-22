import terms from '@shared/data/economy/factions.json';
import { hails } from '@shared/data/world/mediterranean/merchants.json';
import { inSentence, phrase } from './dialogue';
import { fnv1a32 } from './fishing';
import { hostile, type Side } from './factions';
import { company, type Faction } from './fleet';
import type { Vec2 } from '@aos/contracts';
import { distance, loadedCoast, ports } from './geography';
import { goodsById } from './markets';
import type { Contact } from './traffic';

// Mirror Movement/ChallengeWaters. A radius-wide cell needs only its eight neighbours.
const portM = terms.challengeMinPortKm * 1000;
const grid = new Map<string, Vec2[]>();
for (const port of ports) {
  for (const point of [port, port.town.approach]) {
    const key = Math.floor(point.x / portM) + ',' + Math.floor(point.z / portM);
    const bucket = grid.get(key) ?? [];
    bucket.push(point);
    grid.set(key, bucket);
  }
}

export function allowsChallenge(pos: Vec2, coast = loadedCoast()) {
  if (!coast) return false;
  const col = Math.floor(pos.x / portM);
  const row = Math.floor(pos.z / portM);
  for (let i = col - 1; i <= col + 1; i++) {
    for (let j = row - 1; j <= row + 1; j++) {
      for (const p of grid.get(i + ',' + j) ?? []) {
        if ((pos.x - p.x) ** 2 + (pos.z - p.z) ** 2 <= portM ** 2) return false;
      }
    }
  }
  return coast.clearLeg(pos, pos, terms.challengeMinShoreM);
}

// A challenge is a signal from an armed crew. Other human captains are outside this system.
export function challengeTarget(source: Contact, nearby: readonly Contact[], player?: Side) {
  const flag = source.passage?.faction;
  if (source.kind !== 'NPC' || !flag || !company(-source.id).armed) return;
  let closest = terms.challengeRangeM;
  let target: Contact | 'you' | undefined;
  if (player && hostile(flag, player) && source.range <= closest) {
    closest = source.range;
    target = 'you';
  }
  for (const other of nearby) {
    if (other.kind !== 'NPC' || !other.passage || other.passage.faction === flag) continue;
    const gap = distance(source, other);
    if (gap > closest || (gap === closest && target)) continue;
    closest = gap;
    target = other;
  }
  return target;
}

// Merchants give news to their own side and to neutral fleets.
// Guest standing lives in this page, so hostile greetings stay local.
export function guestMerchantNews(ship: Contact, player: Side | undefined) {
  return ship.kind === 'NPC' && ship.passage?.faction === 'Merchants' && !!player && !hostile('Merchants', player);
}

const greetings = new Map(Object.entries(hails));

// Rivals get no interpolated details, even when asked directly about trade.
function refusal(faction: Faction, player: Side, threat: boolean, seed: number) {
  if (player === 'Neutral')
    return threat
      ? phrase(seed, [
          'No friends at your masthead, stranger? Then nobody will miss your purse.',
          'You sail for nobody, stranger. Heave to and count out your silver!',
          'Our guns don’t ask whose side you’re on, stranger.',
          'Pick a side or pay your way, stranger. The guns are run out.',
        ])
      : phrase(seed, [
          'We don’t know you, stranger. You’ll get no word from us.',
          'Bring us something worth hearing, stranger, and then we’ll talk.',
          'Friend of the guild or friend of ours? Make up your mind, stranger.',
          'Sail on, stranger. We talk to our own.',
        ]);
  if (faction === 'Pirates')
    return threat
      ? phrase(seed, [
          'Strike those guild colours! We’ve guns enough to make you.',
          'Hands off those signal flags. Our guns are trained on the guild pennant.',
          'Run back to the guild while you’ve still a mast to carry sail.',
          'Haul down that guild flag or we’ll shoot it down for you.',
        ])
      : phrase(seed, [
          'Save your breath, guild spy. You’ll get no word from us.',
          'Put that glass away. The guild pays you to count our buttons now?',
          'Let the guild find its own news. Off with you!',
          'Turn about. We’ve nothing to say to a guild informer.',
        ]);
  return threat
    ? phrase(seed, [
        'Sheer off, pirate! Come nearer and we’ll fire!',
        'Gunners, stand by. Keep clear of the convoy, pirate.',
        'One more ship’s length and you’ll hear our guns. Sheer off!',
        'Keep your black flag beyond our bows or take a broadside.',
      ])
    : phrase(seed, [
        'Thieves! We’ll tell you nothing. Keep clear!',
        'You can put away that black flag. We know a pirate when we see one.',
        'No word for pirates from this deck. Sheer off!',
        'My orders are to keep these papers out of pirate hands. Stand clear.',
        'Take your questions elsewhere, pirate. Our mouths are shut.',
      ]);
}

export function npcReply(ship: Contact, player: Side | undefined, trade: boolean, exposed: boolean) {
  const trip = ship.passage;
  if (!player || ship.kind !== 'NPC' || !trip || ship.range > terms.rangeM) return '';
  const seed = fnv1a32(`${ship.id}/${trip.departedAt ?? 0}`);
  if (hostile(trip.faction, player))
    return `“${refusal(trip.faction, player, company(-ship.id).armed && exposed, seed)}”`;
  if (!trade) return `“${phrase(seed, greetings.get(trip.role) ?? ['Fair winds, Captain.'])}”`;
  if (trip.faction === 'Pirates') {
    const watch =
      trip.role === 'Lookout'
        ? `I’ve my glass on the approaches to ${trip.home}.`
        : trip.role === 'Prize runner'
          ? `We’re keeping out of sight of the clerks at ${trip.home}.`
          : `We patrol off ${trip.home}.`;
    return phrase(seed, [
      `“${watch} Have a look at prices there before the convoy puts in.”`,
      `“${watch} Check the quay prices before a convoy changes the reckoning.”`,
      `“Ask about prices in ${trip.home} before the convoy arrives. We’ll keep watch offshore.”`,
      `“We’re cruising off ${trip.home}. Get the prices ashore before the convoy beats you to it.”`,
    ]);
  }
  const cargo = inSentence(trip.goods, goodsById.get(trip.goods)?.name ?? 'freight');
  const port = trip.destination;
  const manifest: Record<string, string> = {
    'Mail packet': `Besides the post, we’ve ${cargo} for ${port}.`,
    'Convoy escort': `We carry freight as well as guns. This time it’s ${cargo} for ${port}.`,
    'Guild factor': `My ledger shows ${cargo} consigned to ${port}.`,
    'Harbour pilot': `I know the soundings at ${port}. We’re taking ${cargo} in there.`,
    Chandler: `We’ll put in at ${port} with ${cargo}. How are your stores?`,
    'Bulk trader': `That weight in our hold is ${cargo}, bound for ${port}.`,
    'Fishing tender': `No time to mend nets. We’ve ${cargo} to land at ${port}.`,
    Provisioner: `The purser has ${cargo} down for ${port}.`,
    'Regional carrier': `Next call, ${port}. We’ll put the ${cargo} ashore there.`,
    'Long-haul trader': `It’s a long way to carry ${cargo}, but our orders say ${port}.`,
  };
  const load = manifest[trip.role] ?? `We’ve ${cargo} aboard for ${port}.`;
  return phrase(seed, [
    `“${load} Check today’s prices before you buy.”`,
    `“Bound for ${port} with ${cargo}. I’d ask about prices again before parting with silver.”`,
    `“${load} Get fresh prices before you take on a load.”`,
    `“We took on ${cargo} at ${trip.from} for ${port}. Mind you check the prices before you buy.”`,
    `“${load} Hear the latest prices before you strike a bargain.”`,
  ]);
}
