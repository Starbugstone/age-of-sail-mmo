// media.sh <name> 73 '<ground query with paused=1>' "$(cat "$S/evals/fishing-cycle.js")"
// Sample payout, compress the soak, then follow the full bunt up to the working rail.
const reef = c.inspect().economy.fishing.ground?.id === 'secca-dei-franti';
if (reef) {
  c.setAnchor(true);
  c.step(35);
  if (c.inspect().ship.anchor !== 'holding') throw Error('Secca capture requires a holding anchor');
}
const cast = c.cast();
if (!cast.ok || cast.receipt.bout === reef) throw Error(JSON.stringify(cast));
await c.nextFrames(2);
const side = c.inspect().ship.net.side;
c.setOrbit(side * 36);
c.step(0);
for (let i = 0; i < 80 && c.inspect().ship.net.drawCalls < 2; i++) await c.nextFrames(1);

const advance = c.step.bind(c);
let frame = 0;
// media.sh calls this once for each recorded frame in this disposable, paused browser.
c.step = dt => {
  frame++;
  if (frame === 37) {
    const haul = c.haul();
    if (!haul.ok) throw Error(haul.reason);
  }
  const follow = Math.max(0, Math.min(1, (frame - 34) / 22));
  c.setOrbit(side * (36 + 39 * follow));
  c.setZoom(0.20 - 0.18 * follow);
  return advance(frame > 18 && frame < 37 ? 6.6 : 7 * dt);
};
return {ground: cast.receipt.groundId, bout: cast.receipt.bout, side};
