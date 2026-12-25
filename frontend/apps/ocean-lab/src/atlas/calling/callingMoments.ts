import type { Moment } from '../captainLog/moments';
import { silver } from '../tradeDesk';
import { legText } from './callingGuide';
import {
  callings,
  legsOf,
  levelOf,
  openPairs,
  payFor,
  turning,
  workById,
  type CallingRecord,
  type TaskState,
} from './callingRules';
import { callingName, titleOf } from './callingTerms';
import { taleOf } from './tales';

interface Known {
  readonly record: CallingRecord;
  readonly task: TaskState;
}
/** What to tell when a leg is done, a patron has paid or a calling has grown. `renown` is what the log adds to the payment. */
export function callingMoments(last: Known, next: Known, renown: number): Moment[] {
  const news: Moment[] = [];
  const [before, after] = [last.task.now, next.task.now];
  if (before && after?.key === before.key && after.leg > before.leg)
    news.push({
      kind: 'leg',
      title: legText(before, legsOf(before)[before.leg]!),
      detail: turning(after) ? 'Now choose how it ends' : 'Next: ' + legText(after, legsOf(after)[after.leg]!),
      renown: 0,
    });
  const earned = callings.filter((c) => (next.record.xp[c.id] ?? 0) > (last.record.xp[c.id] ?? 0));
  if (!earned.length) return news;
  // Handing over is the only change left to a paper whose end is chosen, except giving it up, which teaches nothing.
  if (before && before.end !== null && !after && next.task.rev === last.task.rev + 1)
    news.push({
      kind: 'paid',
      title: taleOf(before.work).ends[before.end]!.done,
      detail: 'Paid ' + silver(payFor(before, before.end, last.record)) + ' silver',
      renown,
      patron: workById.get(before.work)!.patron,
    });
  for (const { id } of earned) {
    const level = levelOf(next.record, id);
    if (level > levelOf(last.record, id))
      news.push({
        kind: 'level',
        title: titleOf(id, level)!,
        detail:
          openPairs(next.record).length > openPairs(last.record).length ? 'A new trait to choose' : callingName(id),
        renown: 0,
      });
  }
  return news;
}
