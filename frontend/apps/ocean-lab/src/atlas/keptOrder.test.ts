import { expect, it } from 'vitest';
import { keptOrder } from './keptOrder';
import { HarbourBusy, OrderRefused, SignInNeeded } from './marketRequest';

const order = { commandId: 'a' };
const fails = (e: Error) => () => Promise.reject(e);

it.each([
  ['a lost reply', new TypeError('Failed to fetch')],
  ['a busy harbour', new HarbourBusy('Wait.')],
  ['an ended session', new SignInNeeded('Sign in.', 'unauthenticated')],
])('keeps the order after %s, also when a read is refused later', async (_, error) => {
  const { pending, give } = keptOrder<typeof order>();
  await expect(give(order, fails(error))).rejects.toBe(error);
  expect(pending.value).toBe(order);
  // Only `give` can end the wait, and it answers for this order.
  expect(await give(order, (sent) => Promise.resolve(sent.commandId))).toBe('a');
  expect(pending.value).toBeUndefined();
});

it('ends with a refusal of the order itself', async () => {
  const { pending, give } = keptOrder<typeof order>();
  const refused = new OrderRefused({ code: 'offer_gone', message: 'Gone.' });
  await expect(give(order, fails(refused))).rejects.toBe(refused);
  expect(pending.value).toBeUndefined();
});
