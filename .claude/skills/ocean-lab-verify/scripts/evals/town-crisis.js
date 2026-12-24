// GAME=1 lab-eval.sh body (journeys/captain.md#a-town-in-trouble). Moves the page's clock through the
// next solo crisis and reads what each stage shows: the ribbon, the chart's mark, the slip and the board.
const { soloCrises, tickMs } = await import('/src/atlas/crisis/crisisRules.ts');
const until = async (what, find, sec = 240) => {
  for (const end = performance.now() + sec * 1000; performance.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const found = find();
    if (found) return found;
  }
  throw Error('Not shown in ' + sec + ' s: ' + what);
};
const id = (name) => document.querySelector(`[data-testid="${name}"]`);
const flat = (e) => e.textContent.replace(/\s+/g, ' ').trim();
const realNow = Date.now;
const tick = Math.floor(realNow() / tickMs);
// A crisis that has not begun, so that this page announces every stage.
const crisis = [...Array(480).keys()].map((n) => soloCrises.at(tick + n)).find((c) => c && c.starts > tick);
const out = { port: crisis.port, from: new Date(crisis.starts * tickMs).toISOString(), stages: {} };
for (const [stage, from] of [['warning', crisis.starts], ['peak', crisis.peak], ['worse', crisis.after]]) {
  const shift = (from + 1) * tickMs - realNow();
  Date.now = () => realNow() + shift;
  // The page looks at its clock every 20 s.
  const ribbon = flat(await until(stage + ' ribbon', () => document.querySelector(`.sea-banner[data-stage="${stage}"]`)));
  if (!id('crisis-mark')) (await until('Open chart', () => document.querySelector('[aria-label="Open chart"]'))).click();
  const mark = await until(stage + ' mark on the chart', () => id('crisis-mark'));
  mark.click();
  const slip = await until(stage + ' slip', () => document.querySelector(`[data-testid="crisis-call"][data-stage="${stage}"]`));
  slip.querySelector('button').click();
  const board = await until(stage + ' board', () => document.querySelector(`dialog[open] .crisis-board[data-stage="${stage}"]`));
  out.stages[stage] = { ribbon, mark: mark.getAttribute('aria-label'), slip: flat(slip), board: flat(board) };
  board.closest('dialog').querySelector('.close').click();
}
return out;
