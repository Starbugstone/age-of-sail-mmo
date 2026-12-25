import { expect, it } from 'vitest';
import { bankDoor } from './bankDoor';

/** The file of each attempt, to come or to fail when the test says so. */
function door() {
  const files: { come: () => void; fail: () => void }[] = [];
  const bank = bankDoor(
    () => new Promise<void>((come, fail) => files.push({ come, fail: () => fail(new Error('refused')) })),
  );
  return { ...bank, files };
}

it('opens once its file is here, and tries again after a failure', async () => {
  const { open, label, choose, files } = door();
  const first = choose();
  void choose();
  expect(files, 'one attempt at a time').toHaveLength(1);
  expect([open.value, label.value]).toEqual([undefined, 'Opening bank…']);
  files[0]!.fail();
  await first;
  expect([open.value, label.value]).toEqual([undefined, 'Bank did not open. Try again.']);
  const second = choose();
  files[1]!.come();
  await second;
  expect([open.value, label.value]).toEqual([true, 'Bank']);
});

it('stays closed when another window was chosen, and an old attempt says nothing about a newer one', async () => {
  const { open, label, choose, pass, files } = door();
  const old = choose();
  pass();
  expect(label.value).toBe('Bank');
  const other = choose();
  files[0]!.fail();
  await old;
  expect(label.value, 'the newer attempt goes on').toBe('Opening bank…');
  pass();
  files[1]!.come();
  await other;
  expect([open.value, label.value]).toEqual([undefined, 'Bank']);
});

it('remembers that the bank was chosen after the market, also when it failed or was closed again', async () => {
  const { open, choose, since, files } = door();
  const afterMarket = since();
  expect(afterMarket()).toBe(false);
  const failed = choose();
  files[0]!.fail();
  await failed;
  expect(afterMarket()).toBe(true);
  const next = since();
  const second = choose();
  files[1]!.come();
  await second;
  open.value = false;
  expect(next()).toBe(true);
});
