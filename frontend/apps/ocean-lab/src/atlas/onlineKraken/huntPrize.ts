import type { Moment } from '../captainLog/moments';
import { coins } from '../quest/coins';
import type { KrakenBattle } from '@aos/net-sync';

/** The prize of a won hunt, as the server or the save settled it. Undefined when this captain has no share. */
export function huntPrize(b: KrakenBattle | undefined): Moment | undefined {
  if (b?.result !== 'victory' || b.status === 'withdrawn' || !b.shareMinor) return;
  const hits = b.hits
    ? 'Your guns hit him ' + b.hits + (b.hits === 1 ? ' time.' : ' times.')
    : 'The other crews hit him. Your guns did not.';
  const sunk = b.status === 'sunk' ? ' She went down, and boats picked up the crew.' : '';
  return {
    kind: 'thanks',
    title: hits + sunk,
    detail: 'The Kraken is beaten',
    renown: 0,
    keep: true,
    reward: {
      key: 'hunt:' + b.id,
      gains: [{ kind: 'silver', what: '+' + coins(b.shareMinor), where: 'Your share. It is in your purse.' }],
      next: 'He will be back. The chart shows where he hunts.',
    },
  };
}
