import type { Announcement } from '../announcements';
import { goodsById } from '../markets';
import { crisisKind, type CrisisPage, type Stage } from './crisisRules';

/**
 * The first news of a town in trouble (docs/town-crises.md#what-a-captain-reads). What its slip and its page
 * say is in crisisStory.ts, which loads later. Every figure comes from the page or the shared rules, so no
 * sentence can promise another.
 */
const names: Record<string, Record<Stage, string>> = {
  fever: { warning: 'Fever soon', peak: 'Fever outbreak', better: 'Fever cleared', worse: 'Hunger after fever' },
};
export const stageName = (page: CrisisPage) => names[page.kind]![page.stage];

export const goods = (page: CrisisPage) =>
  crisisKind(page.kind).needs.map((id) => goodsById.get(id)!.name.toLowerCase());
export const needed = (page: CrisisPage) => goods(page).join(' or ');
export const percent = (n: number) => Math.abs(n) + '%';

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
