// Start paused at calm noon on Medium. Inspect the actual indexed water draw,
// including the first frame after each edit, without waiting for shader readiness.
const gl = document.querySelector('#renderCanvas').getContext('webgl2');
const draw = gl.drawElements, link = gl.linkProgram, use = gl.useProgram;
const programs = new Set(), isWater = new WeakMap();
let draws = 0, links = 0, program = gl.getParameter(gl.CURRENT_PROGRAM);
gl.useProgram = function (next) {
  program = next;
  return use.call(this, next);
};
gl.drawElements = function (...args) {
  if (!isWater.has(program)) isWater.set(program, this.getUniformLocation(program, 'windStrength') !== null);
  if (isWater.get(program)) { programs.add(program); draws++; }
  return draw.apply(this, args);
};
gl.linkProgram = function (program) {
  if (this.getAttachedShaders(program).some(shader => this.getShaderSource(shader).includes('wakeMap'))) links++;
  return link.call(this, program);
};
const frames = [];
async function frame(label) {
  const before = draws;
  await c.nextFrames(1);
  frames.push({ label, draws: draws - before });
}
try {
  for (let warm = 0; warm < 120 && !draws; warm++) await c.nextFrames(1);
  if (!draws) throw Error('Medium water did not draw before the transition');
  links = 0;
  c.resume(); c.setEnvironment({ sea: 'storm' }); c.pause();
  for (let tick = 0; tick <= 420; tick++) {
    if (tick) c.step(1 / 30);
    await frame('storm tick ' + tick);
  }
  for (let tenth = 170; tenth <= 200; tenth++) {
    c.setEnvironment({ hour: tenth / 10 });
    await frame('hour ' + tenth / 10);
  }
  for (const hour of [23, 18, 12]) {
    c.setEnvironment({ hour });
    await frame('hour ' + hour);
  }
  const missed = frames.filter(f => f.draws !== 1);
  if (missed.length || programs.size !== 1 || links)
    throw Error(JSON.stringify({ missed, waterPrograms: programs.size, newWaterLinks: links }));
  return { frames: frames.length, waterPrograms: programs.size, newWaterLinks: links, missed };
} finally {
  gl.drawElements = draw;
  gl.linkProgram = link;
  gl.useProgram = use;
}
