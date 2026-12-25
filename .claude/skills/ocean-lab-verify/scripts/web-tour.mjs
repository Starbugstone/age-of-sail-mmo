// The account and admin pages, driven as a person would (journeys/accounts-admin.md). Run through
// web-tour.sh, which creates the two accounts named by TOUR_RUN and removes them afterwards.
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import process from 'node:process';

const { chromium } = createRequire('/app/frontend/package.json')('playwright');
const base = process.env.TOUR_BASE || 'http://php';
const mailpit = process.env.MAILPIT_URL || 'http://mailpit:8025';
const run = process.env.TOUR_RUN;
const first = process.env.TOUR_PASSWORD;
const admin = `tour-admin-${run}@example.test`;
const player = `tour-player-${run}@example.test`;
const second = `${first}-changed`;
const third = `${first}-reset`;

const browser = await chromium.launch();
const errors = [];
const newDevice = async () => {
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(20_000);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
};
// Playwright's time-out messages quote what was typed, and the reset link signs in.
const safe = (text) => text.replaceAll(first, '<password>').replace(/token=[^\s"&]+/g, 'token=<token>');
let step = 0;
let current;
async function check(what, page, body) {
  current = what;
  await body();
  console.log(`ok ${String(++step).padStart(2)} ${what}`);
  if (process.env.SHOT) {
    await mkdir('lab-captures/web-tour', { recursive: true });
    await page.screenshot({ path: `lab-captures/web-tour/${String(step).padStart(2, '0')}.png`, fullPage: true });
  }
}
const shows = (page, text) => page.getByText(text).first().waitFor();
const heading = (page, name) => page.getByRole('heading', { level: 1, name }).waitFor();
const press = (page, name) => page.getByRole('button', { name, exact: true }).click();
async function signIn(page, email, password) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await press(page, 'Sign in');
}
async function signedIn(page, email, password) {
  await signIn(page, email, password);
  await page.waitForURL((url) => url.pathname !== '/login');
  await page.goto('/account');
  await heading(page, /^Captain Tour/);
}
async function signedOut(page) {
  await page.goto('/account');
  if (new URL(page.url()).pathname !== '/login') throw Error(`still signed in at ${page.url()}`);
}
async function resetLink() {
  const query = encodeURIComponent(`to:"${player}" subject:"password"`);
  for (let i = 0; i < 40; i++) {
    const { messages } = await (await fetch(`${mailpit}/api/v1/search?query=${query}`)).json();
    if (messages[0]) {
      const mail = await (await fetch(`${mailpit}/api/v1/message/${messages[0].ID}`)).json();
      const link = /https?:\/\/\S+\/reset-password\?token=[^\s"<>]+/.exec(mail.Text)?.[0];
      if (!link) throw Error('no reset link in the email');
      const url = new URL(link);
      return url.pathname + url.search;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Error(`no email to ${player} in Mailpit`);
}

let status = 0;
try {
  const desk = await newDevice();
  const phone = await newDevice();
  await check('the account page opens after signing in on two devices', desk, async () => {
    await signedIn(desk, player, first);
    await signedIn(phone, player, first);
  });
  await check('a wrong current password is refused', desk, async () => {
    await desk.getByRole('link', { name: 'Change password' }).click();
    await desk.getByLabel('Current password').fill('not-the-password');
    await desk.getByLabel('New password').fill(second);
    await press(desk, 'Save password');
    await desk.locator('#currentPassword-error').waitFor();
  });
  await check('changing the password signs the other device out and keeps this one', desk, async () => {
    await desk.getByLabel('Current password').fill(first);
    await desk.getByLabel('New password').fill(second);
    await press(desk, 'Save password');
    await shows(desk, 'Password changed. Every other session was signed out.');
    await signedOut(phone);
  });
  await check('the old password no longer signs in', phone, async () => {
    await signIn(phone, player, first);
    await phone.getByRole('alert').waitFor();
    await signedIn(phone, player, second);
  });
  await check('Sign out on all devices signs out both', desk, async () => {
    await desk.goto('/account');
    await press(desk, 'Sign out on all devices');
    await shows(desk, 'You are signed out on all devices.');
    await signedOut(desk);
    await signedOut(phone);
  });
  let link;
  await check('a forgotten password sends a reset link', desk, async () => {
    await desk.goto('/login');
    await desk.getByRole('link', { name: 'Forgot your password?' }).click();
    await desk.getByLabel('Email').fill(player);
    await press(desk, 'Send reset link');
    await heading(desk, 'Check your inbox');
    link = await resetLink();
  });
  await check('the link sets a new password once', desk, async () => {
    await desk.goto(link);
    await heading(desk, 'Choose a new password');
    await desk.getByLabel('New password').fill('short');
    await press(desk, 'Save password');
    await desk.locator('#password-error').waitFor();
    await desk.getByLabel('New password').fill(third);
    await press(desk, 'Save password');
    await heading(desk, 'Password changed');
    const again = await desk.goto(link);
    if (again.status() !== 410) {
      await desk.getByLabel('New password').fill(third);
      await press(desk, 'Save password');
    }
    await heading(desk, 'Link expired');
    await signedIn(desk, player, third);
  });

  const office = await newDevice();
  await check('a player cannot open the admin pages', desk, async () => {
    const answer = await desk.goto('/admin');
    if (answer.status() !== 403) throw Error(`/admin answered ${answer.status()} to a player`);
  });
  await check('every admin page opens for the administrator', office, async () => {
    await signedIn(office, admin, first);
    await office.goto('/admin');
    const pages = office.getByRole('navigation', { name: 'Admin' }).getByRole('listitem').getByRole('link');
    const links = await pages.evaluateAll((all) => all.map((a) => [a.textContent, a.getAttribute('href')]));
    const wanted = [
      'Overview /admin',
      'World view /admin/world',
      'NPC fleet /admin/fleet',
      'Town markets /admin/markets',
      'Weather /admin/weather',
      'Players /admin/users',
      'Logs /admin/logs',
      'Settings /admin/settings',
    ];
    const found = links.map(([name, href]) => `${name.trim()} ${href}`);
    if (found.join() !== wanted.join()) throw Error(`admin pages ${found.join(', ')}; expected ${wanted.join(', ')}`);
    for (const [name, href] of links) {
      const answer = await office.goto(href);
      if (answer.status() !== 200) throw Error(`${name} answered ${answer.status()}`);
      await office.getByRole('heading', { level: 1 }).waitFor();
    }
  });
  await check('the administrator finds the player and sets a limit of one captain', office, async () => {
    await office.goto('/admin/users');
    await office.getByRole('searchbox').fill(player);
    await press(office, 'Search');
    await office.getByRole('link', { name: `Tour Player ${run}` }).click();
    await office.getByLabel('Captain limit for this player').fill('1');
    await press(office, 'Save captain limit');
    await shows(office, 'This player may now have 1 captain.');
  });
  await check('the player commissions one captain and is refused a second', desk, async () => {
    await desk.goto('/account/captains');
    await desk.getByLabel("Captain's name").fill(`Tour ${run}`);
    await desk.getByLabel('Home port').selectOption({ label: 'Venice' });
    await press(desk, 'Commission captain');
    await shows(desk, `Captain Tour ${run} is commissioned and is now your default captain.`);
    await desk.goto('/account/captains');
    await shows(desk, 'You have reached your limit of 1 captain.');
  });
  await check('a suspension signs the player out and refuses the next sign-in', office, async () => {
    await office.getByLabel('Reason for suspension').fill('verification tour');
    await press(office, 'Suspend');
    await shows(office, 'Account suspended and signed out.');
    await signedOut(desk);
    await signIn(desk, player, third);
    await shows(desk, 'This account is suspended.');
  });
  await check('lifting it lets the player sign in again', office, async () => {
    await press(office, 'Lift suspension');
    await shows(office, 'Suspension lifted.');
    await signedIn(desk, player, third);
  });
  await check('the log lists what the administrator did', office, async () => {
    await office.getByRole('link', { name: 'All events for this player' }).click();
    await heading(office, 'Logs');
    const types = await office.locator('td code').allTextContents();
    const wanted = ['admin.suspend', 'admin.unsuspend'];
    if (!wanted.every((t) => types.includes(t))) throw Error(`log lists ${types.join(', ')}`);
  });
  await check('deleting the account needs its email address typed', office, async () => {
    await office.goBack();
    await office.getByLabel(/to delete the account/).fill(admin);
    await press(office, 'Delete account');
    await office.getByRole('alert').waitFor();
    await office.getByLabel(/to delete the account/).fill(player);
    await press(office, 'Delete account');
    await shows(office, 'Account deleted.');
    await signedOut(desk);
  });
  if (errors.length) throw Error(`page errors: ${errors.join('; ')}`);
  console.log(`web tour: ${step} checks passed`);
} catch (e) {
  console.error(safe(`FAIL ${current}: ${e instanceof Error ? e.message : e}`));
  status = 1;
} finally {
  await browser.close();
}
process.exit(status);
