import { readSoloLog } from '../captainLog/soloLog';
import { renown } from '../captainLog/logRules';
import { amount, orNull, parse, sift, text, type Found } from '../soloRead';
import { onceSaved, together, type SoloStore } from '../soloStore';
import { pay } from '../soloTrade';
import {
  emptyCompany,
  hire,
  hireProblem,
  lettersDue,
  mayChoose,
  metAt,
  officerById,
  payday,
  release,
  settle,
  signFee,
  spaceKg,
  specialise,
  terms,
  worked,
  type Company,
  type Deed,
  type OfficerId,
} from './companyRules';
import { noteBusiness, readSoloCalling } from '../calling/soloCalling';

/** A solo or guest voyage's officers, beside its purse, hold and log. */
export const soloCompanyKey = 'maestrale.captain.company.v1';

export function inspectCompany(saved: string | null): Found<Partial<Company>> {
  const whole = parse(saved);
  const { save, lost, one, rows, list } = sift({ ...whole });
  if (whole === undefined) lost.add('the officers');
  const name = 'part of the officers’ book';
  const officer = (id: unknown) => officerById.has(id as OfficerId);
  for (const part of ['crew', 'met']) {
    const seen = new Set<unknown>();
    list(part, (id) => officer(id) && !seen.has(id) && !!seen.add(id), name);
  }
  rows('xp', (value, id) => officer(id) && amount(value), name);
  rows('forks', (value, id) => officer(id) && (value === 0 || value === 1), name);
  for (const part of ['rev', 'finds', 'paid']) one(part, amount, name);
  one('owed', amount, 'the wages you owe');
  one('unpaid', (value) => typeof value === 'boolean', name);
  one('port', orNull(text), name);
  // A debt that is gone cannot keep them from their work.
  if (lost.size && !save.owed) save.unpaid = false;
  return { save, lost: [...lost] };
}
export function readSoloCompany(store: SoloStore): Company {
  const { traits } = readSoloCalling(store).record;
  return { ...emptyCompany, ...inspectCompany(store.getItem(soloCompanyKey)).save, traits };
}
const readers = new Set<(store: SoloStore, company: Company) => void>();
/** Told of every change saved here. Answers with the way to stop listening. */
export function onCompany(reader: (store: SoloStore, company: Company) => void) {
  readers.add(reader);
  return () => void readers.delete(reader);
}
function keep(store: SoloStore, company: Company) {
  // The traits are kept with the callings (calling/soloCalling.ts).
  store.setItem(soloCompanyKey, JSON.stringify({ ...company, traits: undefined }));
  onceSaved(store, (saved) => readers.forEach((reader) => reader(saved, company)));
}
/** What a solo rule just did, for the officers. Online the server reads its own receipts instead. */
export function crewWorked(store: SoloStore, command: string, deed: Deed, portRank = 0) {
  const company = readSoloCompany(store);
  const next = worked(company, command, deed, portRank);
  if (next !== company) keep(store, next);
}
/** The purse and hold when an order begins (markets.ts). */
export interface Till {
  readonly purse: number;
  readonly hold: Readonly<Record<string, number>>;
  /** Room left in the hold. */
  readonly freeKg: number;
}
/** Mirrors Wardroom::docked: whoever waits here is found, letters are read, and the officers are paid. */
export function soloDocked(store: SoloStore, port: string, metresFrom: (port: string) => number, till: () => Till) {
  const company = readSoloCompany(store);
  if (!company.crew.length && !company.owed) {
    const met = metAt(company, port);
    const letters = lettersDue(company) > 0;
    if (met.length > company.met.length || (letters && company.port !== port))
      keep(store, { ...company, met, ...(letters && { port, paid: 0 }), rev: company.rev + 1 });
    return;
  }
  if (company.port === port && !company.unpaid) return;
  const { purse, hold } = till();
  const food = terms.foods.some((good) => hold[good]);
  const metres = company.port ? metresFrom(company.port) : 0;
  const done = payday(company, port, metres, readSoloLog(store).entries.size, food, purse);
  together(store, (draft) => {
    if (done.paid) pay(draft, done.paid);
    keep(draft, done.company);
  });
}
export type CompanyAction = 'hire' | 'release' | 'fork' | 'pay';
export interface CompanyOrder {
  readonly action: CompanyAction;
  readonly officer: OfficerId | '';
  readonly fork: 0 | 1;
  readonly total: number;
}
/** Mirrors Wardroom::order. Throws with what to tell the captain. */
export function soloOrder(
  store: SoloStore,
  port: { id: string; rank: number },
  { action, officer: id, fork }: CompanyOrder,
  till: () => Till,
) {
  const company = readSoloCompany(store);
  const { purse, freeKg } = till();
  const buy = (minor: number, next: Company) => {
    if (purse < minor) throw Error('Not enough silver aboard.');
    together(store, (draft) => {
      if (minor) pay(draft, minor);
      keep(draft, next);
      noteBusiness(draft, port.id);
    });
  };
  /** An officer brings gear, and the carpenter's extra room goes ashore with him. */
  const muster = (next: Company, minor = 0) => {
    if (spaceKg(next) - spaceKg(company) > freeKg) throw Error('Insufficient cargo space.');
    buy(minor, next);
  };
  if (action === 'pay') {
    if (!company.owed) throw Error('Nothing is owed.');
    return buy(company.owed, settle(company));
  }
  if (!id || (action !== 'hire' && !company.crew.includes(id))) throw Error('That officer is not aboard.');
  if (action === 'release') return muster(release(company, id));
  if (action === 'fork') {
    if (!mayChoose(company, id)) throw Error('There is nothing to choose now.');
    return muster(specialise(company, id, fork));
  }
  const log = readSoloLog(store);
  const problem = hireProblem(company, id, port.id, port.rank, renown(log));
  if (problem) throw Error(problem);
  muster(hire(company, id, port.id, log.entries.size), signFee(company, id));
}
