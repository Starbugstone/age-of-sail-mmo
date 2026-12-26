import { effectScope, nextTick, ref } from 'vue';
import { afterEach, describe, expect, it } from 'vitest';
import type { Order } from './markets';
import { ACCEPT_OFFER, CHECK_TOTAL, usePriceOffer } from './priceOffer';

const order: Order = { commodity: 'salt', side: 'buy', units: 5, epoch: 1, commandId: 'a' };
let stop = () => {};
function setup() {
  const good = ref<string | undefined>('salt');
  const open = ref(true);
  const message = ref('');
  const scope = effectScope();
  stop = () => scope.stop();
  const offer = scope.run(() => usePriceOffer({ good: () => good.value, open: () => open.value, message }))!;
  offer.ordered();
  return { good, open, message, offer };
}
afterEach(() => stop());

describe('the offer after a moved price', () => {
  it('shows the refused order at its new total and asks to accept it', () => {
    const { offer, message } = setup();
    offer.make(order, 1500, 1600);
    expect(offer.shown.value).toEqual({ from: 1500, to: 1600, side: 'buy', units: 5 });
    expect(message.value).toBe(ACCEPT_OFFER);
  });

  it.each([
    ['the slip was edited meanwhile', (s: ReturnType<typeof setup>) => s.offer.edited()],
    ['trading closed meanwhile', (s: ReturnType<typeof setup>) => (s.open.value = false)],
    ['the slip shows another good', (s: ReturnType<typeof setup>) => (s.good.value = 'grain')],
  ])('is not made when %s', (_, change) => {
    const s = setup();
    change(s);
    s.offer.make(order, 1500, 1600);
    expect(s.offer.made.value).toBeNull();
    expect(s.message.value).toBe(CHECK_TOTAL);
  });

  it('is not made for a retry of an order from before an edit', () => {
    const { offer } = setup();
    offer.edited();
    // The retry sends the first order again, so it is not a new one: `ordered` is not called.
    offer.make(order, 1500, 1600);
    expect(offer.shown.value).toBeNull();
    offer.ordered();
    offer.make(order, 1500, 1600);
    expect(offer.shown.value).not.toBeNull();
  });

  it('is not made for a kept sale of one good while the slip shows another, nor after a return to it', () => {
    const { good, offer, message } = setup();
    // The sale of salt has no answer yet. The captain looks at wine, then sends the salt again.
    good.value = 'wine';
    offer.edited();
    offer.make({ ...order, side: 'sell' }, 1500, 1400);
    expect(offer.shown.value).toBeNull();
    expect(message.value).toBe(CHECK_TOTAL);
    good.value = 'salt';
    expect(offer.shown.value).toBeNull();
  });

  it.each([
    ['trading closes', (s: ReturnType<typeof setup>) => (s.open.value = false)],
    ['the slip turns to another good', (s: ReturnType<typeof setup>) => (s.good.value = 'grain')],
    ['the captain dismisses it', (s: ReturnType<typeof setup>) => s.offer.end()],
  ])('ends when %s, and the receipt no longer asks to accept it', async (_, change) => {
    const s = setup();
    s.offer.make(order, 1500, 1600);
    change(s);
    await nextTick();
    expect(s.message.value).toBe(CHECK_TOTAL);
    s.open.value = true;
    s.good.value = 'salt';
    await nextTick();
    expect(s.offer.shown.value, 'it does not come back').toBeNull();
  });

  it('leaves any other line on the receipt alone when it ends', () => {
    const { offer, message } = setup();
    offer.make(order, 1500, 1600);
    message.value = 'Bought 5 × Salt.';
    offer.end();
    expect(message.value).toBe('Bought 5 × Salt.');
  });
});
