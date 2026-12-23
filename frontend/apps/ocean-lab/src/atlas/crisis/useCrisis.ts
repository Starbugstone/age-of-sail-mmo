import { onScopeDispose, shallowRef, type InjectionKey } from 'vue';
import { readNews } from '../captainLog/serverLog';
import { soloPart } from '../markets';
import type { SoloStore } from '../soloStore';
import { isOlder, soloCrises, soloPage, type CrisisNews, type CrisisPage } from './crisisRules';

/** How often a poll that goes out anyway asks for a newer state. Its own sales answer with it at once. */
const ASK_MS = 180_000;
/** After a stage has run out the next one is asked for soon, and again if the answer is lost. */
const TURN_MS = 15_000;

/**
 * The town in trouble as this captain knows it (docs/town-crises.md). Online the server decides and
 * counts, and this page only says which state it holds. Solo and as a guest the same rules run here,
 * over the captain's own sales.
 */
export function useCrisis(o: { online: boolean; store: SoloStore; now(): number }) {
  const page = shallowRef<CrisisPage>();
  const nowMs = shallowRef(o.now());
  let held = '';
  let askedAt = -Infinity;
  let wanted = true;

  let doubted = '';

  function heard(news: CrisisNews) {
    // The same older state twice is no late answer: the server has gone back, so follow it.
    if (isOlder(news, page.value) && doubted !== news.v) {
      doubted = news.v;
      wanted = true;
      return;
    }
    doubted = '';
    held = news.v;
    page.value = 'port' in news ? news : undefined;
  }
  function refresh() {
    nowMs.value = o.now();
    if (o.online) return;
    const next = soloPage(soloCrises, soloPart(o.store), nowMs.value);
    if (next?.v !== page.value?.v) page.value = next;
  }
  refresh();
  const timer = setInterval(refresh, 20_000);
  if (o.online) readNews('crisis', heard);
  onScopeDispose(() => {
    clearInterval(timer);
    if (o.online) readNews('crisis', undefined);
  });
  return {
    page,
    nowMs,
    refresh,
    /** At a new berth and at the open board: the next poll asks at once. */
    want: () => void (wanted = true),
    /** The state this page holds, on the polls that should bring a newer one. */
    asks(): string | undefined {
      if (!o.online) return undefined;
      const at = o.now();
      const turned = page.value && at >= page.value.untilMs;
      if (!wanted && at - askedAt < (turned ? TURN_MS : ASK_MS)) return undefined;
      wanted = false;
      askedAt = at;
      return held;
    },
  };
}
export type TownCrisis = ReturnType<typeof useCrisis>;

/** What the market and the chart need to show the crisis where it matters. */
export interface CrisisView extends Pick<TownCrisis, 'page' | 'nowMs'> {
  readonly solo: boolean;
  /** Opens the whole board. */
  open(): void;
}
export const crisisKey: InjectionKey<CrisisView> = Symbol('town crisis');
