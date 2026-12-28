import hunt from '@shared/data/pve/kraken-online.json';
import type { Cost, Encounter, End } from '../story/storyData';
import { farthest, type Reach } from './reach';

/** What the pages say beside the sign of quest/reach.ts, and how far a story reaches. Loaded with those pages. */

/** Every effect that a story can have. A new kind does not compile until it is rated here. */
export const storyEffects = {
  share: 'self',
  brief: 'self',
  text: 'self',
  standing: 'self',
  gives: 'self',
  regard: 'self',
  knows: 'self',
  then: 'self',
  ornament: 'self',
} as const satisfies Record<keyof End, Reach>;
export const storyCosts = {
  hours: 'self',
  silverMinor: 'self',
  standing: 'self',
  goods: 'self',
} as const satisfies Record<keyof Cost, Reach>;
export const reachOfStory = ({ choices }: Pick<Encounter, 'choices'>) =>
  farthest({ ...storyCosts, ...storyEffects }, [
    ...choices.flatMap((c) => c.ends),
    ...choices.flatMap((c) => (c.pays ? [c.pays] : [])),
  ]);

/** Of a story and of a commission. */
export const selfWords = 'It touches you and the people in it. No town and no other player is affected.';
/** Of several. */
export const eachWords = 'Each touches you and the people in it. No town and no other player is affected.';
export const goalWords = 'These goals are your own. Where one is shared with other crews, its sign says so.';
export const townWords = (town: string, solo: boolean) =>
  solo
    ? `Prices and food in ${town} change, in your solo world only.`
    : `Prices and food in ${town} change for every captain.`;
export const huntWords = (reach: Reach) =>
  reach === 'crews'
    ? `Up to ${hunt.maxParticipants} crews fight him side by side, and only those who are there take part. ${hunt.restMs / 60_000} minutes after he is beaten, others may try. Prices on land stay the same.`
    : 'In your solo world you meet him alone. Prices on land stay the same.';
/** Why anybody goes after him. */
export const huntStory =
  'Two crews came home this year without their ship and told the same story. Since then the fishing boats stay in when the water goes dark, and their families eat what the garden gives.';
