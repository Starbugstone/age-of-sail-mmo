// GAME=1 RELOAD=1 lab-eval.sh body (journeys/captain.md). The first load writes a log worth one berth
// and a fixed story seed. The reloaded page docks at Venice, answers whoever waits on the quay, signs
// on the supercargo in the tavern and hangs an ornament. Returns what each step showed and saved.
const read = (key) => JSON.parse(localStorage.getItem(key) ?? 'null');
if (!sessionStorage.getItem('seeded')) {
  sessionStorage.setItem('seeded', '1');
  const goals = ['first-sail', 'first-dock', 'first-profit'];
  const entries = goals.map((id) => ({ kind: 'goal', id, at: Date.now(), near: 'gn-3164603' }));
  localStorage.setItem('maestrale.captain.log.v1', JSON.stringify({ counters: {}, hailed: [], entries }));
  localStorage.setItem('maestrale.captain.story.v1', JSON.stringify({ seed: 7, state: {}, dress: '' }));
  // The game may have a log of its own by now: keep this page from saving over the seed.
  Storage.prototype.setItem = () => undefined;
  return 'seeded';
}
// Loading the town and walking to the tavern take minutes on a busy machine.
const until = async (what, find, sec = 240) => {
  for (const end = Date.now() + sec * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
    const found = find();
    if (found) return found;
  }
  const shown = document.body.innerText.replace(/\s+/g, ' ').slice(0, 300);
  throw Error('Not shown in ' + sec + ' s: ' + what + '. On screen: ' + shown);
};
const id = (name) => document.querySelector(`[data-testid="${name}"]`);
const button = (root, text) => [...root.querySelectorAll('button')].find((b) => b.textContent.includes(text));
const purse = () => read('maestrale.solo.trade.v1')?.purse ?? 30000;
const out = {};

(await until('Dock at Venice', () => id('quick-dock'))).click();
// Venice itself is a sight to look at, and its button can come first.
(await until('somebody on the quay', () => document.querySelector('.meet[data-testid="story-call"] button'))).click();
const scene = await until('the story', () => id('story')?.open && id('story'));
const pick = await until('an open choice', () => scene.querySelector('[data-choice]:not([disabled])'));
const choices = [...scene.querySelectorAll('[data-choice]')];
const flat = (e) => e.textContent.replace(/\s+/g, ' ').trim();
const terms = (b) => flat(b.querySelector('.terms') ?? b);
out.story = {
  title: flat(scene.querySelector('h2')),
  ask: flat(scene.querySelector('.ask')),
  choices: choices.map((b) => [b.dataset.choice, b.disabled, terms(b)]),
};
const before = purse();
pick.click();
await until('the outcome', () => scene.querySelector('h3'));
out.story.decided = read('maestrale.captain.story.v1').state.done;
out.story.purseChange = purse() - before;
out.story.changes = [...id('story-changes').children].map(flat);
scene.querySelector('.shut').click();

(await until('the tavern', () => id('port-tavern'))).click();
const table = await until('an officer in the tavern', () => id('tavern-officers'));
out.tavern = [...table.querySelectorAll('strong')].map((e) => e.textContent);
button(table, 'Hear the terms').click();
const book = await until('the wardroom', () => id('captain-log')?.open && id('captain-log'));
out.rank = book.querySelector('.rank h3').textContent;
const till = purse();
const sign = await until('Sign on', () => book.querySelector('[data-hire]'));
if (sign.disabled) throw Error('Cannot sign on: ' + sign.nextElementSibling?.textContent);
sign.click();
out.aboard = (await until('the officer aboard', () => book.querySelector('.officer .now'))).textContent;
out.fee = till - purse();
out.crew = read('maestrale.captain.company.v1').crew;

out.tabs = [...book.querySelectorAll('[role="tab"]')].map((t) => t.textContent.trim());
[...book.querySelectorAll('[role="tab"]')].find((t) => t.textContent.trim() === 'Ship').click();
const scroll = await until('the ornaments', () => book.querySelector('[data-ornament="figurehead-scroll"]'));
scroll.click();
await until('the ornament worn', () => scroll.getAttribute('aria-pressed') === 'true');
out.dress = read('maestrale.captain.story.v1').dress;
// SwiftShader can still show the tavern without the log at this point.
await new Promise((r) => setTimeout(r, 10_000));
return out;
