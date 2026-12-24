import { readSoloLog } from '../captainLog/soloLog';
import { renown } from '../captainLog/logRules';
import type { SoloStore } from '../soloStore';
import {
  emptyCompany,
  hire,
  hireProblem,
  lettersDue,
  mayChoose,
  metAt,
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
import { soloTraits } from './traits';

/** A solo or guest voyage's officers, beside its purse, hold and log. */
export const soloCompanyKey = 'maestrale.captain.company.v1';

export function readSoloCompany(store: SoloStore): Company {
  try {
    const saved = JSON.parse(store.getItem(soloCompanyKey) ?? 'null') as Company | null;
    return { ...emptyCompany, ...saved, traits: soloTraits(store) };
  } catch {
    return { ...emptyCompany, traits: soloTraits(store) };
  }
}
const readers = new Set<(store: SoloStore, company: Company) => void>();
/** Told of every change saved here. Answers with the way to stop listening. */
export function onCompany(reader: (store: SoloStore, company: Company) => void) {
  readers.add(reader);
  return () => void readers.delete(reader);
}
function keep(store: SoloStore, company: Company) {
  store.setItem(soloCompanyKey, JSON.stringify({ ...company, traits: undefined }));
  tellCompany(store, company);
}
/** The officers changed, or the captain's own traits did. */
export function tellCompany(store: SoloStore, company = readSoloCompany(store)) {
  for (const reader of readers) reader(store, company);
}
/** What a solo rule just did, for the officers. Online the server reads its own receipts instead. */
export function crewWorked(store: SoloStore, command: string, deed: Deed, portRank = 0) {
  const company = readSoloCompany(store);
  const next = worked(company, command, deed, portRank);
  if (next !== company) keep(store, next);
}
/** The purse and hold these orders are paid from (markets.ts). */
export interface Till {
  readonly purse: number;
  readonly hold: Readonly<Record<string, number>>;
  /** Room left in the hold. */
  readonly freeKg: number;
  readonly pay: (minor: number) => void;
}
/** Mirrors Wardroom::docked: whoever waits here is found, letters are read, and the officers are paid. */
export function soloDocked(store: SoloStore, port: string, metresFrom: (port: string) => number, till: () => Till) {
  const company = readSoloCompany(store);
  if (!company.crew.length && !company.owed) {
    const met = metAt(company, port);
    const letters = lettersDue(company) > 0;
    if (met.length > company.met.length || (letters && company.port !== port))
      keep(store, { ...company, met, port: letters ? port : company.port, rev: company.rev + 1 });
    return;
  }
  if (company.port === port && !company.unpaid) return;
  const { purse, hold, pay } = till();
  const food = terms.foods.some((good) => hold[good]);
  const metres = company.port ? metresFrom(company.port) : 0;
  const done = payday(company, port, metres, readSoloLog(store).entries.size, food, purse);
  if (done.paid) pay(done.paid);
  keep(store, done.company);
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
  const { purse, freeKg, pay } = till();
  const spend = (minor: number) => {
    if (purse < minor) throw Error('Not enough silver aboard.');
    pay(minor);
  };
  /** An officer brings gear, and the carpenter's extra room goes ashore with him. */
  const muster = (next: Company, minor = 0) => {
    if (spaceKg(next) - spaceKg(company) > freeKg) throw Error('Insufficient cargo space.');
    spend(minor);
    keep(store, next);
  };
  if (action === 'pay') {
    if (!company.owed) throw Error('Nothing is owed.');
    spend(company.owed);
    return keep(store, settle(company));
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
