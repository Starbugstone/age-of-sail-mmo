import terms from '@shared/data/economy/factions.json';
import { company, type Faction } from './fleet';
import { distance } from './geography';
import { goodsById } from './markets';
import type { Contact } from './traffic';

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

export function npcReply(ship: Contact, player: Faction | undefined, trade: boolean) {
  const trip = ship.passage;
  if (!player || ship.kind !== 'NPC' || !trip || ship.range > terms.rangeM) return '';
  const crew = company(-ship.id);
  if (player !== trip.faction) {
    if (trip.faction === 'Pirates')
      return crew.armed
        ? '“Strike your colours, guild dog! Your silver or your ship!”'
        : '“Off with you, guild spy! You’ll get no word from us.”';
    return crew.armed
      ? '“Sheer off, pirate! Come nearer and we’ll fire!”'
      : '“Thieves! We’ll tell you nothing. Keep clear!”';
  }
  if (!trade) return '“Fair winds! ' + crew.hail + '”';
  const cargo = goodsById.get(trip.goods)?.name.toLowerCase();
  return trip.faction === 'Pirates'
    ? '“Watch the ' +
        cargo +
        ' ships bound for ' +
        trip.destination +
        '. Check prices there before the convoy arrives.”'
    : '“We’re carrying ' + cargo + ' to ' + trip.destination + '. Check the current prices before you buy.”';
}
