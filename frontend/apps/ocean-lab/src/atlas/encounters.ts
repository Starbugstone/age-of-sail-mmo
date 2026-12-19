import terms from '@shared/data/economy/factions.json';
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
export function challengeTarget(source: Contact, nearby: readonly Contact[], player?: Faction) {
  const flag = source.passage?.faction;
  if (source.kind !== 'NPC' || !flag || !company(-source.id).armed) return;
  let closest = terms.challengeRangeM;
  let target: Contact | 'you' | undefined;
  if (player && player !== flag && source.range <= closest) {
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

// Only allied merchants can give a shared guest a dated market observation.
// Guest standing lives in this page, so hostile greetings stay local.
export function guestMerchantNews(ship: Contact, player: Faction | undefined) {
  return ship.kind === 'NPC' && ship.passage?.faction === 'Merchants' && player === 'Merchants';
}

export function npcReply(ship: Contact, player: Faction | undefined, trade: boolean, exposed: boolean) {
  const trip = ship.passage;
  if (!player || ship.kind !== 'NPC' || !trip || ship.range > terms.rangeM) return '';
  const crew = company(-ship.id);
  if (player !== trip.faction) {
    if (trip.faction === 'Pirates')
      return crew.armed && exposed
        ? '“Strike your colours, guild dog! Your silver or your ship!”'
        : '“Off with you, guild spy! You’ll get no word from us.”';
    return crew.armed && exposed
      ? '“Sheer off, pirate! Come nearer and we’ll fire!”'
      : '“Thieves! We’ll tell you nothing. Keep clear!”';
  }
  if (!trade) return '“Fair winds! ' + crew.hail + '”';
  const cargo = goodsById.get(trip.goods)?.name.toLowerCase();
  return trip.faction === 'Pirates'
    ? '“On patrol off ' + trip.home + '. Check prices there before the convoy arrives.”'
    : '“We’re carrying ' + cargo + ' to ' + trip.destination + '. Check the current prices before you buy.”';
}
