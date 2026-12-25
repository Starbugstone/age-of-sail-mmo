import { computed, shallowRef, watch, type Ref } from 'vue';
import type { Order } from './markets';

const MOVED = 'The price moved before the order filled. ';
export const ACCEPT_OFFER = MOVED + 'Accept the new price or change the amount.';
export const CHECK_TOTAL = MOVED + 'Check the new total before you order.';

/**
 * The offer after a refusal for a moved price: Accept resends the order at its new total. The offer
 * lives only while the slip can show it, and the receipt asks to accept only while there is one.
 */
export function usePriceOffer(o: {
  /** The good on the order slip. */
  good: () => string | undefined;
  /** Whether trading here is open. */
  open: () => boolean;
  /** The line on the receipt. */
  message: Ref<string>;
}) {
  const made = shallowRef<{ order: Order; from: number; to: number } | null>(null);
  /** Counts edits of the slip, so that a slow refusal offers no order the captain has changed meanwhile. */
  let edits = 0;
  /** `edits` when the order in flight was given. A retry sends that same order, so it keeps the count. */
  let asked = 0;
  const shown = computed(() => {
    const m = made.value;
    if (!m || !o.open() || m.order.commodity !== o.good()) return null;
    if (m.order.side !== 'buy' && m.order.side !== 'sell') return null;
    return { from: m.from, to: m.to, side: m.order.side, units: m.order.units };
  });
  function end() {
    made.value = null;
    if (o.message.value === ACCEPT_OFFER) o.message.value = CHECK_TOTAL;
  }
  // At once: an offer that ends in the very tick it was made would otherwise go unseen.
  watch(
    shown,
    (now) => {
      if (!now && made.value) end();
    },
    { flush: 'sync' },
  );
  return {
    made,
    shown,
    end,
    edited: () => void (edits += 1),
    ordered: () => void (asked = edits),
    /** Offers the refused order at its new total, unless the slip has moved on, and says what to do. */
    make(order: Order, from: number, to: number) {
      made.value = edits === asked ? { order, from, to } : null;
      if (!shown.value) made.value = null;
      o.message.value = made.value ? ACCEPT_OFFER : CHECK_TOTAL;
    },
  };
}
