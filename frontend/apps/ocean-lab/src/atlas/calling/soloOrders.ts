import { noteDeed } from '../captainLog/soloLog';
import { spaceKg } from '../company/companyRules';
import { readSoloCompany, type Till } from '../company/soloCompany';
import { together, type SoloStore } from '../soloStore';
import { pay } from '../soloTrade';
import {
  carry,
  drop,
  finished,
  mayCarry,
  noTask,
  payFor,
  portOf,
  start,
  turning,
  workById,
  type Offer,
} from './callingRules';
import { keepCalling, readSoloCalling } from './soloCalling';

/** What a captain asks: online and solo alike. */
export type CallingOrder =
  | { readonly action: 'take'; readonly offer: string }
  /** These name the paper this page shows: another tab may hold the next one by now. */
  | { readonly action: 'choose' | 'finish'; readonly offer: string; readonly end: 0 | 1 }
  | { readonly action: 'drop'; readonly offer: string }
  | { readonly action: 'carry'; readonly traits: readonly string[] };

/** Mirrors App\Calling\Commissions::order. Throws with what to tell the captain. Answers with the pay. */
export function soloCallingOrder(
  store: SoloStore,
  /** The town she lies in, if any, and the papers on its board. */
  port: string | undefined,
  board: readonly Offer[],
  order: CallingOrder,
  /** Of the traits or the commission that the captain saw: another tab may have saved since. */
  rev: number,
  till: () => Till,
  utcMs: number,
): number {
  const saved = readSoloCalling(store);
  const { record, task } = saved;
  if (order.action === 'carry' && record.rev !== rev) throw Error('Your traits have changed. Look again.');
  if (order.action !== 'carry' && task.rev !== rev) throw Error('The commission in hand has changed. Look again.');
  const ashore = () => {
    if (!port) throw Error('Dock at a town first.');
    return port;
  };
  if (order.action === 'take') {
    ashore();
    if (task.now) throw Error('One commission at a time. Finish or give up the one in hand.');
    const offer = board.find((o) => o.key === order.offer);
    if (!offer || offer.until <= utcMs || record.taken[offer.key]) throw Error('That paper is no longer on the board.');
    keepCalling(store, { ...saved, task: start(task, offer) });
    return 0;
  }
  if (order.action === 'carry') {
    ashore();
    if (!mayCarry(record, order.traits)) throw Error('Those traits cannot be carried together.');
    if (saved.business === port && record.traits.some((id) => !order.traits.includes(id)))
      throw Error('You have done business here. Put a trait aside in another port, before you trade there.');
    const company = readSoloCompany(store);
    if (spaceKg({ ...company, traits: order.traits }) - spaceKg(company) > till().freeKg)
      throw Error('Insufficient cargo space.');
    keepCalling(store, { ...saved, record: carry(record, order.traits) });
    return 0;
  }
  const { now } = task;
  if (!now) throw Error('No commission in hand.');
  if (now.key !== order.offer || (order.action === 'finish' && now.end !== null && now.end !== order.end))
    throw Error('The commission in hand has changed. Look again.');
  if (order.action === 'drop') {
    keepCalling(store, { ...saved, task: drop(task) });
    return 0;
  }
  const known = workById.has(now.work);
  if (order.action === 'choose') {
    if (!known || !turning(now) || now.end !== null) throw Error('There is nothing to decide now.');
    keepCalling(store, { ...saved, task: { rev: task.rev + 1, now: { ...now, end: order.end } } });
    return 0;
  }
  if (now.end === null || !known || !turning(now)) throw Error('There is still something to do first.');
  if (ashore() !== portOf(now, now.end)) throw Error('This is not where it is expected.');
  const reward = payFor(now, now.end, record);
  const next = { ...saved, record: finished(record, now, now.end, utcMs), task: { ...noTask, rev: task.rev + 1 } };
  together(store, (draft) => {
    pay(draft, -reward);
    keepCalling(draft, next);
    noteDeed(draft, { type: 'patron', id: workById.get(now.work)!.patron }, utcMs, port);
  });
  return reward;
}
