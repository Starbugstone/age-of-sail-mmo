import type { Moment } from '../captainLog/moments';
import type { Gain } from '../quest/rewards';
import { coins } from '../quest/coins';
import { legText, say, workTitle } from './callingGuide';
import {
  badgeOf,
  callings,
  endOf,
  legsOf,
  levelOf,
  openPairs,
  rates,
  readBadge,
  turning,
  workById,
  type CallingRecord,
  type Task,
  type TaskState,
} from './callingRules';
import { callingName, firstName, titleOf } from './callingTerms';
import { taleOf } from './tales';

interface Known {
  readonly record: CallingRecord;
  readonly task: TaskState;
}
/** What the server, or the solo save, answered to the hand-over. */
export interface Settled {
  /** Unknown when another page of this captain got the answer. */
  readonly silverMinor?: number;
  /** What the log added. */
  readonly renown: number;
}
/**
 * The paper that this very change handed over. It is the only change left to one whose end is chosen, except
 * giving it up, which teaches nothing. After more than one change nobody can say which paper was paid.
 */
export const handedOver = (last: Known, next: Known): Task | undefined => {
  const hand = last.task.now;
  const learned = callings.some((c) => (next.record.xp[c.id] ?? 0) > (last.record.xp[c.id] ?? 0));
  return hand && hand.end !== null && learned && next.task.rev === last.task.rev + 1 ? hand : undefined;
};
/** New titles that came with changes this page has missed. */
export const grown = (last: Known, next: Known): Moment[] =>
  callings.flatMap(({ id }) => {
    const level = levelOf(next.record, id);
    if (level <= levelOf(last.record, id)) return [];
    const open = openPairs(next.record).length > openPairs(last.record).length;
    return [
      {
        kind: 'title',
        title: titleOf(id, level)!,
        detail: open ? 'A new trait to choose' : callingName(id),
        renown: 0,
      },
    ];
  });

/** What to tell when a leg is done. */
export function legMoments(last: Known, next: Known): Moment[] {
  const [before, after] = [last.task.now, next.task.now];
  if (!before || after?.key !== before.key || after.leg <= before.leg) return [];
  const legs = legsOf(before);
  return [
    {
      kind: 'leg',
      title: legText(before, legs[before.leg]!),
      detail: turning(after) ? 'Next: choose how it ends' : 'Next: ' + legText(after, legs[after.leg]!),
      step: `Step ${after.leg} of ${legs.length + 1} done`,
      renown: 0,
    },
  ];
}
/** What to tell when a commission is over: everything it brought, from the answer and from the record that came with it. */
export function paidMoment(last: Known, next: Known, hand: Task, settled: Settled): Moment {
  const { silverMinor, renown } = settled;
  const { friend, crosses } = endOf(hand, hand.end!);
  const gains: Gain[] = [
    silverMinor === undefined
      ? { kind: 'silver', what: 'The pay', where: 'In your purse. Another page of yours received it.' }
      : { kind: 'silver', what: '+' + coins(silverMinor), where: 'In your purse.' },
  ];
  for (const { id } of callings) {
    const more = (next.record.xp[id] ?? 0) - (last.record.xp[id] ?? 0);
    if (more <= 0) continue;
    gains.push({
      kind: 'skill',
      what: `+${more} experience as ${callingName(id).toLowerCase()}`,
      where: 'On the Commissions page of your log.',
    });
    const level = levelOf(next.record, id);
    if (level > levelOf(last.record, id))
      gains.push({
        kind: 'title',
        what: 'A new title: ' + titleOf(id, level)!,
        // Others see only the calling that has come farthest.
        where:
          readBadge(badgeOf(next.record))?.calling === id
            ? 'Beside your name.'
            : 'On the Commissions page of your log.',
      });
  }
  if (renown) gains.push({ kind: 'renown', what: `+${renown} renown`, where: 'It counts for your rank, in the log.' });
  const regard = (id: string, now: number) => next.record.regard[id] === now && last.record.regard[id] !== now;
  const share = rates.regardPercent + '%';
  if (friend && regard(friend, 1))
    gains.push({
      kind: 'friend',
      what: firstName(friend) + ' is your friend now',
      where: `Pays you ${share} more from the next errand on.`,
    });
  if (crosses && regard(crosses, -1))
    gains.push({
      kind: 'friend',
      what: firstName(crosses) + ' is cross with you',
      where: `Pays you ${share} less from the next errand on.`,
      loss: true,
    });
  return {
    kind: 'paid',
    title: say(taleOf(hand.work).ends[hand.end!]!.done, hand),
    detail: workTitle(hand),
    ...(crosses && { closed: 'The commission is over' }),
    renown: 0,
    patron: workById.get(hand.work)!.patron,
    keep: true,
    reward: {
      key: `work:${hand.key}:${last.task.rev}`,
      gains,
      next:
        openPairs(next.record).length > openPairs(last.record).length
          ? 'You have a new trait to choose, on the Commissions page of your log.'
          : 'New papers hang on the board of every bigger port.',
    },
  };
}
