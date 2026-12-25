import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fleetBank } from './fleetBank';
import { helm } from './marketRequest';

type Body = { epoch: number; commandId?: string; amountMinor?: number };
type Request = { path: string; body?: Body };
/** What the server or the line does with each request. The rest are answered. */
let answer: (request: Request) => Response | undefined;
let sent: Request[] = [];
const statement = { serverTimeMs: 1, balanceMinor: 100, purseMinor: 200, withdrawFeeBp: 100, recent: [] };
const lost = () => {
  throw Error('Failed to fetch');
};
const refused = (code: string, status = 409) =>
  Response.json({ error: { code, message: 'Dock at a town first.' } }, { status });
const transfers = () => sent.filter(({ path }) => path.startsWith('bank/'));

beforeEach(() => {
  sent = [];
  answer = () => undefined;
  // A 401 tells the page that the session ended.
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('fetch', (url: string, init?: { body?: string }) => {
    const request = {
      path: url.replace('/api/v1/', ''),
      body: init?.body && (JSON.parse(init.body) as Body),
    } as Request;
    sent.push(request);
    return new Promise<Response>((resolve) => {
      const port = request.path.split('movement/dock/')[1];
      resolve(answer(request) ?? Response.json(port ? { port, epoch: request.body!.epoch } : statement));
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

it('repeats a transfer without a reply as it was, also from the town and with a new helm', async () => {
  const bank = fleetBank();
  answer = ({ path }) => (path === 'bank/deposit' ? lost() : undefined);
  await bank.transfer({ epoch: 4, berth: 'gn-1' }, { side: 'deposit', amountMinor: 100 });
  expect(sent.map(({ path }) => path)).toEqual(['movement/dock/gn-1', 'bank/deposit']);
  expect(bank.notice.value).toContain('No confirmation');

  answer = () => undefined;
  await bank.transfer({ epoch: 5 });
  const [first, second] = transfers();
  expect(first!.body).toMatchObject({ epoch: 4, amountMinor: 100 });
  expect(second).toEqual(first);
  expect(bank.notice.value).toBe('Transfer confirmed.');
  expect(bank.pending.value).toBeUndefined();
  await bank.transfer({ epoch: 5 });
  expect(transfers()).toHaveLength(2);
});

it('sends a transfer that never left from where the captain is now', async () => {
  const bank = fleetBank();
  answer = ({ path }) => (path.startsWith('movement/dock/') ? lost() : undefined);
  await bank.transfer({ epoch: 4, berth: 'gn-1' }, { side: 'withdraw', amountMinor: 50 });
  expect(transfers()).toEqual([]);
  expect(bank.pending.value).toBeDefined();

  answer = () => undefined;
  await bank.transfer({ epoch: 6, berth: 'gn-2' });
  expect(sent.at(-3)).toEqual({ path: 'movement/dock/gn-2', body: { epoch: 6 } });
  expect(transfers().map(({ body }) => body)).toEqual([expect.objectContaining({ epoch: 6, amountMinor: 50 })]);
});

it('does not take a transfer for sent while the berth is renewed', async () => {
  const bank = fleetBank();
  let end = (_: boolean) => {};
  helm.moored = new Promise((done) => (end = done));
  const done = bank.transfer({ epoch: 4 }, { side: 'deposit', amountMinor: 100 });
  await Promise.resolve();
  helm.moored = undefined;
  end(false);
  expect(await done).toBe(false);
  expect(transfers()).toEqual([]);
  expect(bank.pending.value).toMatchObject({ sent: false });
  expect(bank.notice.value).toBe('The transfer has not left. The mooring ended.');
  bank.drop();
  expect(bank.pending.value).toBeUndefined();
});

it('forgets a transfer that the bank refused, and sends one at a time', async () => {
  const bank = fleetBank();
  answer = ({ path }) => (path === 'bank/deposit' ? refused('dock_required') : undefined);
  const order = { side: 'deposit', amountMinor: 100 } as const;
  await Promise.all([bank.transfer({ epoch: 4 }, order), bank.transfer({ epoch: 4 }, order)]);
  expect(transfers()).toHaveLength(1);
  expect(bank.pending.value).toBeUndefined();
  expect(bank.notice.value).toContain('Dock at a town first.');
});

it.each([
  ['unauthenticated', 401],
  ['captain_unknown', 409],
  ['captain_unknown', 403],
  ['rate_limited', 429],
])('keeps a sent transfer on %s (%i), which is answered before the receipt is looked up', async (code, status) => {
  const bank = fleetBank();
  const order = { side: 'deposit', amountMinor: 100 } as const;
  answer = ({ path }) => (path === 'bank/deposit' ? lost() : undefined);
  await bank.transfer({ epoch: 4 }, order);
  answer = ({ path }) => (path === 'bank/deposit' ? refused(code, status) : undefined);
  await bank.transfer({ epoch: 4 });
  expect(bank.notice.value).toContain('No confirmation');
  answer = () => undefined;
  // Another order cannot take its place.
  expect(await bank.transfer({ epoch: 5 }, { side: 'withdraw', amountMinor: 7 })).toBe(true);
  const [first, ...repeats] = transfers();
  expect(repeats).toEqual([first, first]);
});

it('drops only a transfer that never left, and reads a fresh statement while one waits', async () => {
  const bank = fleetBank();
  answer = ({ path }) => (path.startsWith('movement/dock/') ? lost() : undefined);
  await bank.transfer({ epoch: 4, berth: 'gn-1' }, { side: 'withdraw', amountMinor: 50 });
  expect(bank.pending.value).toMatchObject({ side: 'withdraw', amountMinor: 50, sent: false });
  bank.drop();
  expect(bank.pending.value).toBeUndefined();

  answer = ({ path }) => (path === 'bank/deposit' ? lost() : undefined);
  await bank.transfer({ epoch: 4 }, { side: 'deposit', amountMinor: 100 });
  bank.drop();
  await bank.refresh();
  expect(sent.at(-1)!.path).toBe('bank');
  expect(bank.statement.value).toEqual(statement);
  expect(transfers()).toHaveLength(1);
  expect(bank.pending.value).toMatchObject({ amountMinor: 100, sent: true });
});

it('says that a sent transfer was not made, without a reason that is about an older helm', async () => {
  const bank = fleetBank();
  answer = ({ path }) => (path === 'bank/deposit' ? lost() : undefined);
  await bank.transfer({ epoch: 4 }, { side: 'deposit', amountMinor: 100 });
  answer = ({ path }) => (path === 'bank/deposit' ? refused('helm_required') : undefined);
  await bank.transfer({ epoch: 5 });
  expect(bank.pending.value).toBeUndefined();
  expect(bank.notice.value).toBe('The bank did not make this transfer. You can order it again.');
  await bank.refresh(true);
  expect(bank.notice.value, 'still to be read when the window opens again').toContain('did not make');
  await bank.refresh();
  expect(bank.notice.value).toBe('');
});

it('says nothing in the words of the browser when the line times out', async () => {
  const bank = fleetBank();
  answer = () => {
    throw new DOMException('signal timed out', 'TimeoutError');
  };
  await bank.transfer({ epoch: 4 }, { side: 'deposit', amountMinor: 100 });
  expect(bank.notice.value).toBe('No confirmation.');
  await bank.refresh();
  expect(bank.notice.value).toBe(' Refresh the statement.');
});

it.each(['movement/dock/gn-1', 'bank/deposit', 'bank'])(
  'hides the balances of a captain this tab has lost (%s)',
  async (asked) => {
    const bank = fleetBank();
    await bank.refresh();
    expect(bank.statement.value).toEqual(statement);
    answer = ({ path }) => (path === asked ? refused('captain_unknown') : undefined);
    await bank.transfer({ epoch: 4, berth: 'gn-1' }, { side: 'deposit', amountMinor: 100 });
    expect(bank.statement.value).toBeUndefined();
    expect(bank.notice.value).toContain('Reload the game.');
  },
);
