import { shallowRef } from 'vue';
import { OrderRefused } from './marketRequest';

/**
 * An order that waits for its answer. Only the answer to the order itself ends the wait: a refusal of
 * anything else, such as the list read beside it, says nothing about an order whose reply was lost.
 */
export function keptOrder<Order>() {
  const pending = shallowRef<Order>();
  async function give<Answer>(order: Order, send: (order: Order) => Promise<Answer>) {
    pending.value = order;
    try {
      const answer = await send(order);
      pending.value = undefined;
      return answer;
    } catch (e) {
      if (e instanceof OrderRefused) pending.value = undefined;
      throw e;
    }
  }
  return { pending, give };
}
