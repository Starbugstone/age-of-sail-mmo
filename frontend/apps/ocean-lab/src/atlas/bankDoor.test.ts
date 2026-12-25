import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bankDoor } from './bankDoor';

beforeEach(() => void vi.stubGlobal('window', new EventTarget()));
afterEach(() => vi.unstubAllGlobals());
const click = (control: boolean) => {
  const event = new Event('click');
  Object.defineProperty(event, 'target', { value: { closest: () => (control ? {} : null) } });
  window.dispatchEvent(event);
};
const press = (code: string) => window.dispatchEvent(Object.assign(new Event('keydown'), { code }));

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

it.each([
  ['any control: settings, a window, Return aboard', () => click(true), undefined],
  ['a shortcut', () => press('KeyL'), undefined],
  ['nothing, only walking', () => (press('KeyW'), press('ArrowLeft')), true],
  ['nothing, only the sea or the street', () => click(false), true],
])('lets the last choice win while its file loads: %s', async (_, act, opened) => {
  const { open, label, choose, files } = door();
  const attempt = choose();
  act();
  files[0]!.come();
  await attempt;
  expect([open.value, label.value]).toEqual([opened, 'Bank']);
  // Once it is open or given up, nothing the player presses concerns the door.
  click(true);
  expect(open.value).toBe(opened);
});

it('starts afresh when its own button is pressed again', async () => {
  const { open, label, choose, files } = door();
  void choose();
  click(true);
  const second = choose();
  expect(label.value).toBe('Opening bank…');
  files[1]!.come();
  await second;
  expect(open.value).toBe(true);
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
