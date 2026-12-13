import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiClient, CookieJar, parseSetCookie } from './http.mjs';

const answer = (status, body, cookies = [], headers = {}) => ({
  status,
  headers: { getSetCookie: () => cookies, get: (name) => headers[name] ?? null },
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

test('Set-Cookie parsing keeps the value and spots deletions', () => {
  assert.deepEqual(parseSetCookie('PHPSESSID=abc=123; path=/; HttpOnly; SameSite=lax'), { name: 'PHPSESSID', value: 'abc=123', expired: false });
  assert.equal(parseSetCookie('a=b; Max-Age=0').expired, true);
  assert.equal(parseSetCookie('a=b; expires=Thu, 01 Jan 1970 00:00:01 GMT').expired, true);
  assert.equal(parseSetCookie('a=b; expires=Thu, 01 Jan 2099 00:00:01 GMT', 0).expired, false);
  assert.equal(parseSetCookie('a=deleted; path=/').expired, true);
  assert.equal(parseSetCookie('nonsense'), null);
});

test('the jar replaces, deletes and joins cookies', () => {
  const jar = new CookieJar();
  assert.equal(jar.header(), '');
  jar.store(['sid=one; path=/', 'theme=dark']);
  jar.store(['sid=two; HttpOnly']);
  assert.equal(jar.header(), 'sid=two; theme=dark');
  jar.store(['theme=x; Max-Age=0', 'broken']);
  assert.equal(jar.header(), 'sid=two');
  assert.equal(jar.size, 1);
});

test('requests are same-origin JSON and carry the session forward', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    return seen.length === 1 ? answer(200, { user: { id: 1 } }, ['PHPSESSID=s1; path=/']) : answer(200, { serverTimeMs: 5 });
  };
  const client = new ApiClient({ baseUrl: 'http://127.0.0.1:8620/', fetchImpl });
  const login = await client.post('/api/v1/auth/login', { email: 'a@example.test', password: 'x' });
  assert.equal(login.ok, true);
  const sync = await client.post('/api/v1/movement/sync', { epoch: 1 });
  assert.equal(seen[1].url, 'http://127.0.0.1:8620/api/v1/movement/sync');
  assert.equal(seen[0].init.headers.Cookie, undefined);
  assert.equal(seen[1].init.headers.Cookie, 'PHPSESSID=s1');
  assert.equal(seen[1].init.headers.Origin, 'http://127.0.0.1:8620');
  assert.equal(seen[1].init.headers['Content-Type'], 'application/json');
  assert.equal(seen[1].init.body, '{"epoch":1}');
  assert.deepEqual(sync.body, { serverTimeMs: 5 });
  assert.equal(sync.code, null);
});

test('two clients do not share a session', async () => {
  const fetchImpl = async (_url, init) => answer(200, { cookie: init.headers.Cookie ?? null }, init.headers.Cookie ? [] : [`sid=${Math.random()}`]);
  const a = new ApiClient({ baseUrl: 'http://h', fetchImpl });
  const b = new ApiClient({ baseUrl: 'http://h', fetchImpl });
  await a.post('/x', {});
  await b.post('/x', {});
  assert.notEqual(a.jar.header(), b.jar.header());
});

test('errors expose status, code and Retry-After; transport failures do not throw', async () => {
  const limited = new ApiClient({ baseUrl: 'http://h', fetchImpl: async () => answer(429, { error: { code: 'rate_limited', message: 'slow down' } }, [], { 'Retry-After': '3' }) });
  const response = await limited.post('/x', {});
  assert.deepEqual([response.ok, response.status, response.code, response.retryAfterSec], [false, 429, 'rate_limited', 3]);

  const html = new ApiClient({ baseUrl: 'http://h', fetchImpl: async () => answer(500, '<h1>boom</h1>') });
  assert.equal((await html.post('/x', {})).code, 'not_json');

  const down = new ApiClient({ baseUrl: 'http://h', fetchImpl: async () => { throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); } });
  const failed = await down.post('/x', {});
  assert.deepEqual([failed.ok, failed.status, failed.code, failed.body.error.message], [false, 0, 'network', 'ECONNREFUSED']);
});

test('injected delay is applied in both directions and counted in the latency', async () => {
  let t = 0;
  const delays = [];
  const client = new ApiClient({
    baseUrl: 'http://h',
    fetchImpl: async () => answer(200, {}),
    delayMs: () => { delays.push(1); return 15; },
  });
  const before = performance.now();
  const response = await client.post('/x', {});
  t = performance.now() - before;
  assert.equal(delays.length, 2);
  assert.ok(response.ms >= 28 && t >= 28, `${response.ms}`);
});
