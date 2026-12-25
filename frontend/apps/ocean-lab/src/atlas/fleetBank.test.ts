import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fleetBank } from './fleetBank';

type Body = { epoch: number; commandId?: string; amountMinor?: number };
type Request = { path: string; body?: Body };
/** What the server or the line does with each request. The rest are answered. */
let answer: (request: Request) => Response | undefined;
let sent: Request[] = [];
const statement = { serverTimeMs: 1, balanceMinor: 100, purseMinor: 200, withdrawFeeBp: 100, recent: [] };
const lost = () => {
  throw Error('Failed to fetch');
};
const refused = (code: string) => Response.json({ error: { code, message: 'Dock at a town first.' } }, { status: 409 });
const transfers = () => sent.filter(({ path }) => path.startsWith('bank/'));

beforeEach(() => {
  sent = [];
  answer = () => undefined;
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
  await bank.refresh({ epoch: 4, berth: 'gn-1' }, { side: 'deposit', amountMinor: 100 });
  expect(sent.map(({ path }) => path)).toEqual(['movement/dock/gn-1', 'bank/deposit']);
  expect(bank.notice.value).toContain('No confirmation');

  answer = () => undefined;
  await bank.refresh({ epoch: 5 });
  const [first, second] = transfers();
  expect(first!.body).toMatchObject({ epoch: 4, amountMinor: 100 });
  expect(second).toEqual(first);
  expect(bank.notice.value).toBe('Transfer confirmed.');
  expect(bank.pending.value).toBeUndefined();
  await bank.refresh({ epoch: 5 });
  expect(transfers()).toHaveLength(2);
});

it('sends a transfer that never left from where the captain is now', async () => {
  const bank = fleetBank();
  answer = ({ path }) => (path.startsWith('movement/dock/') ? lost() : undefined);
  await bank.refresh({ epoch: 4, berth: 'gn-1' }, { side: 'withdraw', amountMinor: 50 });
  expect(transfers()).toEqual([]);
  expect(bank.pending.value).toBeDefined();

  answer = () => undefined;
  await bank.refresh({ epoch: 6, berth: 'gn-2' });
  expect(sent.at(-3)).toEqual({ path: 'movement/dock/gn-2', body: { epoch: 6 } });
  expect(transfers().map(({ body }) => body)).toEqual([expect.objectContaining({ epoch: 6, amountMinor: 50 })]);
});

it('forgets a transfer that the bank refused, and sends one at a time', async () => {
  const bank = fleetBank();
  answer = ({ path }) => (path === 'bank/deposit' ? refused('dock_required') : undefined);
  const order = { side: 'deposit', amountMinor: 100 } as const;
  await Promise.all([bank.refresh({ epoch: 4 }, order), bank.refresh({ epoch: 4 }, order)]);
  expect(transfers()).toHaveLength(1);
  expect(bank.pending.value).toBeUndefined();
  expect(bank.notice.value).toContain('Dock at a town first.');
});
