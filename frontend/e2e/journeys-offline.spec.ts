/**
 * Offline voyages on the shared sea (docs/movement-sync.md#offline-voyages), end to end: sign in,
 * open the Mediterranean with `?mp=1`, plot a course of about a minute and a half, close the tab,
 * come back while the ship is still under way and once more after it has arrived.
 *
 * Needs the backend and a lab whose dev server proxies `/api` to it, so it only runs with
 * AOS_E2E_ONLINE=1. From the repository root, with this checkout's stack up:
 *
 *   AOS_API_URL=http://host.docker.internal:$API_PORT LAB_PORT=$LAB_PORT \
 *     .claude/skills/ocean-lab-verify/scripts/lab-up.sh --recreate
 *   cd frontend && AOS_E2E_ONLINE=1 AOS_E2E_SUITES=journeys LAB_URL=http://127.0.0.1:$LAB_PORT \
 *     npx playwright test e2e/journeys-offline.spec.ts
 *
 * The spec creates its own captain with `app:user:create` and places the ship in open Ionian water
 * with one SQL row, through `docker compose` of this checkout (COMPOSE_PROJECT_NAME applies).
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './support/lab';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** Open water, 30 km or more from any coast; the fallback wind (from 315°) makes east a broad reach. */
const SEA = { x: 219300, z: -55660 };
/** The minimap spans 3400 m across its width (MediterraneanGame.vue). */
const MINIMAP_SPAN_M = 3400;
const COURSE_M = 1300;
const INTENT = '{"seq":0,"headingDeg":90,"sails":"furled","rowing":false}';

interface Inspection {
  state: string;
  serverNowMs: number | null;
  ownPlan: { epoch: number; rev: number; end: string; t0: number; start: { x: number; z: number } } | null;
  voyage: {
    status: string;
    waypoints: { x: number; z: number }[];
    remainingSeconds: number | null;
    distanceSailedM: number;
    arrivedAtMs?: number;
  } | null;
  voyageActive: boolean;
  lastError: string | null;
}

function compose(...args: string[]): string {
  return execFileSync('docker', ['compose', '-f', '.docker/compose.yaml', '--env-file', '.docker/.env', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

/** A confirmed captain whose ship rests at SEA with a lease that has already ended. */
function captainAtSea(email: string, password: string, name: string): void {
  compose(
    'exec',
    '-T',
    '-u',
    'app',
    '-e',
    `AOS_PASSWORD=${password}`,
    'php',
    'bin/console',
    'app:user:create',
    email,
    name,
  );
  const t = Date.now() - 120_000;
  const plan = (id: string) =>
    `CONCAT('{"v":1,"actorId":', ${id}, ',"sceneId":"sea:mediterranean","epoch":1,"rev":1,"t0":${t},` +
    `"start":{"x":${SEA.x},"z":${SEA.z},"h":1.5708,"v":0},"legs":[],"endMs":${t},"end":"open",` +
    `"wind":{"rev":0,"fromDeg":315,"kn":12,"sea":"breeze"},"intent":${INTENT}}')`;
  compose(
    'exec',
    '-T',
    '-u',
    'app',
    'php',
    'bin/console',
    'dbal:run-sql',
    `INSERT INTO movement_actor (user_id, scene_id, hull_id, join_id, load_permille, epoch, revision, intent_seq, intent, plan,
       plan_end_ms, lease_until_ms, lease_renewed_ms, updated_at_ms)
     SELECT u.id, 'sea:mediterranean', 'hero-merchant', '', 0, 1, 1, 0,
       '${INTENT}', '{}', ${t}, ${t}, ${t}, ${t}
     FROM user_account u WHERE u.email = '${email}'`,
  );
  // The plan carries the movement actor's own id, which is not the account id.
  compose(
    'exec',
    '-T',
    '-u',
    'app',
    'php',
    'bin/console',
    'dbal:run-sql',
    `UPDATE movement_actor m JOIN user_account u ON u.id = m.user_id SET m.plan = ${plan('m.id')} WHERE u.email = '${email}'`,
  );
}

const inspect = (page: Page): Promise<Inspection> =>
  page.evaluate(() =>
    (window as unknown as { __aosMultiplayer: { inspect(): Inspection } }).__aosMultiplayer.inspect(),
  );

/** Opens the shared sea and waits until the session is live and the scene drawn. */
async function openSea(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto('/?mp=1&quality=low');
  await page.waitForFunction(
    () => {
      const m = (window as unknown as { __aosMultiplayer?: { inspect(): Inspection } }).__aosMultiplayer?.inspect();
      return m?.state === 'live' && m.ownPlan !== null && m.serverNowMs !== null;
    },
    null,
    { timeout: 150_000 },
  );
  await expect(page.getByTestId('minimap')).toBeVisible({ timeout: 150_000 });
  return page;
}

/** Closes the tab the way a player does: the page hides, the client leaves, the voyage sails on. */
async function closeTab(page: Page): Promise<void> {
  await page.goto('about:blank');
  await page.close();
}

const distance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test.skip(process.env.AOS_E2E_ONLINE !== '1', 'needs the backend: AOS_E2E_ONLINE=1 with a lab proxying /api');

test('a course set online keeps sailing while the tab is closed', async ({ page, context }) => {
  test.setTimeout(8 * 60_000);
  const stamp = Date.now().toString(36);
  const email = `voyage-${stamp}@example.test`;
  const password = `voyage-local-${stamp}`;
  captainAtSea(email, password, `Voyager ${stamp}`);

  // Sign in through the lab's /api proxy: the browser context keeps the session cookie.
  await page.goto('/?quality=low');
  const login = await context.request.post('/api/v1/auth/login', { data: { email, password } });
  expect(login.status()).toBe(200);
  await page.goto('about:blank');

  let sea = await openSea(context);
  const joined = await inspect(sea);
  expect(distance(joined.ownPlan!.start, SEA)).toBeLessThan(1);
  expect(joined.voyage).toBeNull();

  // Plot a waypoint 1.3 km east on the minimap.
  const map = sea.getByTestId('minimap').locator('canvas');
  const box = (await map.boundingBox())!;
  await map.click({ position: { x: box.width / 2 + (box.width * COURSE_M) / MINIMAP_SPAN_M, y: box.height / 2 } });
  await sea.waitForFunction(
    () =>
      (window as unknown as { __aosMultiplayer: { inspect(): Inspection } }).__aosMultiplayer.inspect().voyage
        ?.status === 'sailing',
    null,
    { timeout: 30_000 },
  );
  const set = await inspect(sea);
  const waypoint = set.voyage!.waypoints[0]!;
  expect(distance(waypoint, SEA)).toBeGreaterThan(COURSE_M - 100);
  const eta = set.voyage!.remainingSeconds!;
  expect(eta).toBeGreaterThan(40);
  expect(eta).toBeLessThan(180);
  const setAt = set.serverNowMs!;
  await expect(sea.getByTestId('waypoint-eta')).toHaveAttribute('data-source', 'server');

  // Close the tab a few seconds into the voyage.
  await sea.waitForTimeout(5_000);
  await closeTab(sea);

  // Back while still under way: the ship is further along the course, with less time to go.
  await page.waitForTimeout(Math.max(10_000, (eta * 1000) / 2 - 10_000));
  sea = await openSea(context);
  const midway = await inspect(sea);
  const elapsed = (midway.serverNowMs! - setAt) / 1000;
  expect(midway.voyage?.status).toBe('sailing');
  expect(midway.voyage!.remainingSeconds!).toBeLessThan(eta - elapsed + 20);
  expect(midway.voyage!.remainingSeconds!).toBeGreaterThan(eta - elapsed - 20);
  const along = distance(midway.ownPlan!.start, SEA);
  expect(along).toBeGreaterThan(200);
  expect(along).toBeLessThan(distance(waypoint, SEA));
  // The ship sails the straight course to the waypoint.
  expect(Math.abs(midway.ownPlan!.start.z - SEA.z)).toBeLessThan(60);
  await expect(sea.getByTestId('away-note')).toContainText('While you were away your ship sailed');
  await expect(sea.getByTestId('away-note')).toContainText('to the waypoint');
  await closeTab(sea);

  // Back after the estimated arrival: at the waypoint, at rest, and told so.
  const arriveBy = setAt + eta * 1000 + 15_000;
  await page.waitForTimeout(Math.max(1_000, arriveBy - (midway.serverNowMs! + 5_000)));
  sea = await openSea(context);
  const back = await inspect(sea);
  expect(back.voyage?.status).toBe('arrived');
  expect(back.voyage!.arrivedAtMs!).toBeLessThan(back.serverNowMs!);
  // The plan may already be the hold the helm sends after a join; either starts at the arrival.
  expect(distance(back.ownPlan!.start, waypoint)).toBeLessThanOrEqual(40);
  await expect(sea.getByTestId('away-note')).toContainText('reached its waypoint');
  await sea.getByTestId('away-note').getByRole('button', { name: 'Dismiss' }).click();
  await expect(sea.getByTestId('away-note')).toHaveCount(0);
  expect(back.lastError).toBeNull();
  await closeTab(sea);
});

test('a captain returns beyond the old six-hour cutoff without taking the helm at a stale position', async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  const stamp = Date.now().toString(36);
  const email = `long-${stamp}@example.test`;
  const password = `voyage-local-${stamp}`;
  captainAtSea(email, password, `Pilot ${stamp}`);
  await page.goto('/?quality=low');
  const login = await context.request.post('/api/v1/auth/login', { data: { email, password } });
  expect(login.status()).toBe(200);
  await page.goto('about:blank');
  const move = async (command: string, data: object) => {
    const response = await context.request.post('/api/v1/movement/' + command, { data });
    expect(response.status()).toBe(200);
    return (await response.json()) as { epoch: number };
  };
  const { epoch } = await move('join', { sceneId: 'sea:mediterranean', hullId: 'hero-merchant' });
  const waypoints = Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? { x: SEA.x + 100000, z: SEA.z } : SEA));
  await move('voyage', { epoch, commandId: 'long-voyage-' + stamp, waypoints, sails: 'full' });
  await move('leave', { epoch });
  const first = await openSea(context);
  expect((await inspect(first)).voyage?.waypoints).toEqual(waypoints);
  await closeTab(first);

  // Age this local fixture's voyage and lease together. No game endpoint accepts client time.
  const gap = 13 * 3600000;
  compose(
    'exec',
    '-T',
    '-u',
    'app',
    'php',
    'bin/console',
    'dbal:run-sql',
    `UPDATE movement_voyage v JOIN movement_actor m ON v.actor_id=m.id JOIN user_account u ON u.id=m.user_id
     SET v.t0_ms=v.t0_ms-${gap}, v.checkpoint=JSON_SET(v.checkpoint, '$.t', CAST(JSON_VALUE(v.checkpoint, '$.t') AS SIGNED)-${gap}),
         m.lease_until_ms=m.lease_until_ms-${gap}
     WHERE u.email='${email}'`,
  );
  const joins: number[] = [];
  context.on('response', (r) => {
    if (r.url().endsWith('/movement/join')) joins.push(r.status());
  });
  const next = await openSea(context);
  expect(joins).toEqual([202, 202, 200]);
  const resumed = await inspect(next);
  expect(resumed.voyage?.status).toBe('sailing');
  expect(resumed.voyage?.distanceSailedM).toBeGreaterThan(200000);
  expect(resumed.voyage?.waypoints).toEqual(waypoints);
  expect(resumed.serverNowMs! - resumed.ownPlan!.t0).toBeLessThan(60000);
  await expect(next.getByTestId('offline-status')).toHaveText('Sails offline');
  await closeTab(next);
});
