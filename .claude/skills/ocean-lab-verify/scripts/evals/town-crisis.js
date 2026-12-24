// GAME=1 lab-eval.sh body (journeys/captain.md#a-town-in-trouble). Moves the page's clock through the
// next solo crisis and reads what each stage shows: the ribbon, the chart's mark, the slip and the board.
const { soloCrises, tickMs } = await import('/src/atlas/crisis/crisisRules.ts');
const { stageName } = await import('/src/atlas/crisis/crisisWords.ts');
const { towns } = await import('/src/atlas/chart.ts');
const until = async (what, find, sec = 240) => {
  for (const end = performance.now() + sec * 1000; performance.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    const found = find();
    if (found) return found;
  }
  const shown = (document.querySelector('.directory') ?? document.body).innerText.replace(/\s+/g, ' ').slice(0, 300);
  throw Error('Not shown in ' + sec + ' s: ' + what + '. On screen: ' + shown);
};
const id = (name) => document.querySelector(`[data-testid="${name}"]`);
const flat = (e) => e.innerText.replace(/\s+/g, ' ').trim();
const realNow = Date.now;
const tick = Math.floor(realNow() / tickMs);
// A crisis that has not begun, so that this page announces every stage.
const crisis = [...Array(480).keys()].map((n) => soloCrises.at(tick + n)).find((c) => c && c.starts > tick);
const town = towns.find((t) => t.id === crisis.port).name;
const out = { town, from: new Date(crisis.starts * tickMs).toISOString(), stages: {} };
for (const [stage, from] of [['warning', crisis.starts], ['peak', crisis.peak], ['worse', crisis.after]]) {
  const shift = (from + 1) * tickMs - realNow();
  Date.now = () => realNow() + shift;
  // The page looks at its clock every 20 s, and a ribbon stands for 8 s. A crisis already on may come first.
  const name = stageName({ kind: crisis.kind, stage });
  const ribbon = await until(stage + ' ribbon', () => {
    const shown = document.querySelector('[data-testid="sea-banner"] .ribbon.crisis');
    return shown?.querySelector('strong').textContent === town + ': ' + name.toLowerCase() && flat(shown);
  });
  if (!id('crisis-mark')) (await until('Open chart', () => document.querySelector('[aria-label="Open chart"]'))).click();
  const mark = await until(stage + ' mark on the chart', () => {
    const shown = id('crisis-mark');
    return shown?.getAttribute('aria-label').startsWith(name + ' in ' + town) && shown;
  });
  mark.click();
  const slip = await until(stage + ' slip', () => document.querySelector(`[data-testid="crisis-call"][data-stage="${stage}"]`));
  slip.querySelector('button').click();
  const board = await until(stage + ' board', () => document.querySelector(`dialog[open] .crisis-board[data-stage="${stage}"]`));
  out.stages[stage] = { ribbon, mark: mark.getAttribute('aria-label'), slip: flat(slip), board: flat(board) };
  board.closest('dialog').querySelector('.close').click();
}
return out;
