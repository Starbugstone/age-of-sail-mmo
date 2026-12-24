// GAME=1 lab-eval.sh body: the Market book window and the 3D town preview of the solo game
// (SKILL.md, "Solo market book"). Opens the book a new captain starts with, docks at Venice, opens it again,
// reads the prices, follows Show on chart and opens See it in 3D. Throws at the first thing that is missing.
const until = async (what, find, sec = 240) => {
  for (const end = Date.now() + sec * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
    const found = find();
    if (found) return found;
  }
  const shown = document.body.innerText.replace(/\s+/g, ' ').slice(0, 300);
  throw Error('Not shown in ' + sec + ' s: ' + what + '. On screen: ' + shown);
};
const id = (name) => document.querySelector(`[data-testid="${name}"]`);
const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
const book = () => document.querySelector('dialog[aria-labelledby="book-title"][open]');
const flat = (e) => e.textContent.replace(/\s+/g, ' ').trim();
const out = {};

// The B key opens it, and Close shuts it.
await until('the helm', () => id('quick-dock'));
// Orders show before the ship takes keys, so press until it opens.
await until('the book after B', () => {
  if (!book()) document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB', key: 'b', bubbles: true }));
  return book();
});
const venice = () => book()?.querySelector('li[data-port="gn-3164603"]');
await until('Venice among the first charts', venice);
out.before = [flat(book().querySelector('.search span')), flat(venice().querySelector('.news'))];
button(book(), 'Close').click();
await until('the book closed', () => !book());

id('quick-dock').click();
(await until('the quay market', () => id('port-market'))).click();
await until('the market board', () => document.querySelector('[aria-label="Local market"]'));
button(document, 'Back to town').click();
(await until('the way aboard', () => id('port-board'))).click();
await until('Undock', () => [...document.querySelectorAll('button')].some((b) => /Undock/.test(b.textContent)));

(await until('the Market book button', () => id('open-book'))).click();
const row = await until('Venice in the book', venice);
out.after = [flat(book().querySelector('.search span')), flat(row.querySelector('.news'))];
if (!out.after[1].includes('seen in port')) throw Error('Docking left the news as it was: ' + out.after[1]);
button(row, 'Prices').click();
const table = await until('the price table', () => row.querySelector('table'));
out.goods = table.querySelectorAll('tbody tr').length;
out.firstGood = flat(table.querySelector('tbody tr'));
if (!out.goods) throw Error('Venice is in the book without a price');

button(row, 'Show on chart').click();
await until('the chart on Venice', () => !book() && button(document, 'See it in 3D'));
button(document, 'See it in 3D').click();
const visit = await until('the town preview', () => document.querySelector('section[aria-label="Town preview"]'));
await until('the drawn town', () => /Drag to turn/.test(visit.querySelector('[role="status"]').textContent));
out.preview = flat(visit.querySelector('.caption'));
return out;
