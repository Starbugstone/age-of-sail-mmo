import { noteDeed } from '../captainLog/soloLog';
import { spaceKg } from '../company/companyRules';
import { readSoloCompany, tellCompany, type Till } from '../company/soloCompany';
import type { SoloStore } from '../soloStore';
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
  | { readonly action: 'choose'; readonly end: 0 | 1 }
  | { readonly action: 'finish' | 'drop' }
  | { readonly action: 'carry'; readonly traits: readonly string[] };

/** Mirrors App\Calling\Commissions::order. Throws with what to tell the captain. Answers with the pay. */
export function soloCallingOrder(
  store: SoloStore,
  /** The town she lies in, if any, and the papers on its board. */
  port: string | undefined,
  board: readonly Offer[],
  order: CallingOrder,
  till: () => Till,
  utcMs: number,
): number {
  const saved = readSoloCalling(store);
  const { record, task } = saved;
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
    const company = readSoloCompany(store);
    if (spaceKg({ ...company, traits: order.traits }) - spaceKg(company) > till().freeKg)
      throw Error('Insufficient cargo space.');
    keepCalling(store, { ...saved, record: carry(record, order.traits) });
    tellCompany(store);
    return 0;
  }
  const { now } = task;
  if (!now) throw Error('No commission in hand.');
  if (order.action === 'drop') {
    keepCalling(store, { ...saved, task: drop(task) });
    return 0;
  }
  if (order.action === 'choose') {
    if (!turning(now) || now.end !== null) throw Error('There is nothing to decide now.');
    keepCalling(store, { ...saved, task: { rev: task.rev + 1, now: { ...now, end: order.end } } });
    return 0;
  }
  if (now.end === null || !turning(now)) throw Error('There is still something to do first.');
  if (ashore() !== portOf(now, now.end)) throw Error('This is not where it is expected.');
  const pay = payFor(now, now.end, record);
  till().pay(-pay);
  keepCalling(store, { record: finished(record, now, now.end, utcMs), task: { ...noTask, rev: task.rev + 1 } });
  noteDeed(store, { type: 'patron', id: workById.get(now.work)!.patron }, utcMs, port);
  return pay;
}
