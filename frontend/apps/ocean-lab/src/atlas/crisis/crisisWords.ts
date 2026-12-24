import type { Announcement } from '../announcements';
import { goodsById } from '../markets';
import { counting, crisisKind, reliefDays, thanksUnits, type CrisisPage, type Stage } from './crisisRules';

/**
 * What a captain reads about a town in trouble (docs/town-crises.md#what-a-captain-reads). Every
 * figure comes from the page or the shared rules, so no sentence can promise another.
 */
const names: Record<string, Record<Stage, string>> = {
  fever: { warning: 'Fever soon', peak: 'Fever outbreak', better: 'Fever cleared', worse: 'Hunger after fever' },
};
export const stageName = (page: CrisisPage) => names[page.kind]![page.stage];

/** Whole days, hours or minutes, never less than is left. */
export function timeLeft(ms: number) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return minutes + ' min';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + ' h' + (hours < 6 && minutes % 60 ? ' ' + (minutes % 60) + ' min' : '');
  return Math.floor(hours / 24) + ' d' + (hours % 24 ? ' ' + (hours % 24) + ' h' : '');
}
const goods = (page: CrisisPage) => crisisKind(page.kind).needs.map((id) => goodsById.get(id)!.name.toLowerCase());
export const needed = (page: CrisisPage) => goods(page).join(' or ');
const percent = (n: number) => Math.abs(n) + '%';

export function crisisRibbon(page: CrisisPage, town: string, solo: boolean): Announcement {
  const kind = crisisKind(page.kind);
  const everyone = solo ? '.' : ' for everyone.';
  const detail = {
    warning: 'Load ' + needed(page) + ' now. Sales count once it starts.',
    peak: 'Sell ' + needed(page) + ': it pays ' + percent(kind.peakValuePercent) + ' more.',
    better: 'Its own goods cost ' + percent(kind.betterValuePercent) + ' less' + everyone,
    worse: 'Its own goods cost ' + percent(kind.worseValuePercent) + ' more' + everyone,
  }[page.stage];
  return { kind: 'crisis', title: town + ': ' + stageName(page).toLowerCase(), detail, stage: page.stage };
}

/** One line for the helm, the quay and the market. */
export function crisisLine(page: CrisisPage, nowMs: number, here = false) {
  const left = timeLeft(page.untilMs - nowMs);
  if (page.stage === 'warning') return 'Starts in ' + left + '. Load ' + needed(page) + ' elsewhere.';
  if (page.stage === 'peak')
    return page.met
      ? 'Enough food has come. Relief starts in ' + left + '.'
      : 'Sell ' +
          needed(page) +
          (here ? ' here. ' : ' there. ') +
          page.got +
          ' of ' +
          page.goal +
          ' units, ' +
          left +
          ' left.';
  const { betterValuePercent, worseValuePercent } = crisisKind(page.kind);
  if (page.stage === 'better') return 'Its own goods cost ' + percent(betterValuePercent) + ' less for ' + left + '.';
  return 'No food for sale. Its own goods cost ' + percent(worseValuePercent) + ' more for ' + left + '.';
}

export interface CrisisText {
  readonly lead: string;
  /** What each part means, heading first. */
  readonly rows: readonly (readonly [heading: string, words: string])[];
}
export function crisisText(page: CrisisPage, town: string, solo: boolean): CrisisText {
  const kind = crisisKind(page.kind);
  const food = needed(page);
  const everyone = solo ? '' : ', for every captain';
  const cheaper = town + ' sells its own goods for ' + percent(kind.betterValuePercent) + ' less' + everyone;
  const good = cheaper + ', for ' + reliefDays.join(' to ') + ' days.';
  const bad =
    town +
    ' sells no ' +
    food +
    ' for a day, and its own goods cost ' +
    percent(kind.worseValuePercent) +
    ' more' +
    everyone +
    '.';
  const free = ['If you stay away', 'You lose nothing: no silver, no standing, and no town likes you less.'] as const;
  const brought = solo ? 'You brought ' + page.got : 'All captains together brought ' + page.got;
  if (page.stage === 'warning')
    return {
      lead: 'Fever is coming to ' + town + '. It will need food from the sea.',
      rows: [
        [
          'What you can do',
          'Load ' +
            food +
            ' elsewhere. Once the outbreak starts, ' +
            town +
            ' pays ' +
            percent(kind.peakValuePercent) +
            ' more, and only then do sales count.',
        ],
        ['Until then', town + ' keeps its own ' + goods(page).join(' and ') + ' and sells none.'],
        ['If enough comes', good],
        ['If too little comes', bad],
        free,
      ],
    };
  const pays = 'It pays ' + percent(kind.peakValuePercent) + ' more, and every unit counts.';
  if (page.stage === 'peak' && page.met)
    return {
      lead: 'Enough food has come to ' + town + '.',
      rows: [
        ['What changes then', cheaper + ', for at least ' + reliefDays[0] * 24 + ' hours. It sells food again.'],
        ['Until then', 'You can still sell ' + food + ' there. ' + pays],
      ],
    };
  if (page.stage === 'peak')
    return {
      lead: town + ' has fever and needs food.',
      rows: [
        [
          'What you can do',
          'Sell ' +
            food +
            ' in the ' +
            town +
            ' market. ' +
            pays +
            ' If the store is full of one, sell the other, or try again in half an hour.',
        ],
        ['If ' + page.goal + ' units come in time', good],
        ['If too little comes', bad],
        free,
      ],
    };
  if (page.stage === 'better')
    return {
      lead: 'The fever is over. ' + brought + ' units of food.',
      rows: [['What changed', cheaper + '. It sells food again.']],
    };
  const still =
    town +
    ' still sells no ' +
    food +
    ', and its own goods cost ' +
    percent(kind.worseValuePercent) +
    ' more' +
    everyone +
    '.';
  return {
    lead: 'Too little food came. ' + brought + ' of the ' + page.goal + ' units it needed.',
    rows: [
      ['What changed', still],
      ['What you lost', 'Nothing of your own: no silver, no standing, and no town likes you less.'],
    ],
  };
}

/** What this captain's own fleet did, and how far the pennant is. `pennant`: this captain has it already. */
export function yourPart(page: CrisisPage, pennant: boolean, nowMs: number) {
  if (page.stage === 'warning') return '';
  const missing = thanksUnits - page.yours;
  const units = page.yours ? page.yours + (page.yours === 1 ? ' unit. ' : ' units. ') : 'Nothing yet. ';
  const open = counting(page, nowMs);
  if (!open && !page.yours) return 'Nothing this time.';
  if (pennant) return units + 'You have the saffron pennant.';
  if (missing <= 0) return units + 'Your fleet has done its part.';
  if (!open) return units.trim();
  return (
    units +
    (page.yours ? missing + ' more earn' : 'Sell ' + missing + ' units to earn') +
    ' a saffron pennant for your ship.'
  );
}
