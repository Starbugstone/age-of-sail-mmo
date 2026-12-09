// Start paused at calm noon on Medium. Inspect the actual indexed water draw,
// including the first frame after each edit, without waiting for shader readiness.
const gl = document.querySelector('#renderCanvas').getContext('webgl2');
const draw = gl.drawElements, link = gl.linkProgram;
const programs = new Set(), isWater = new WeakMap();
let draws = 0, links = 0;
gl.drawElements = function (...args) {
  const program = this.getParameter(this.CURRENT_PROGRAM);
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
  while (!draws) await c.nextFrames(1);
  links = 0;
  c.resume(); c.setEnvironment({ sea: 'storm' }); c.pause();
  for (let second = 0; second <= 15; second++) {
    if (second) c.step(1);
    await frame('storm ' + second);
  }
  for (const hour of [15, 16, 17, 17.5, 18, 18.5, 19, 20, 23, 18, 12]) {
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
}
