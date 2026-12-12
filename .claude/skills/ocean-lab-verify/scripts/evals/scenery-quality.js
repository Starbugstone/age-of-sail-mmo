// Sample the actual WebGL bindings at draw time. Works with both Vite modules
// and the production bundle, where Babylon isn't separately importable.
const gl = document.querySelector('#renderCanvas').getContext('webgl2');
const draw = gl.drawElements, instanced = gl.drawElementsInstanced;
const layouts = new WeakMap();
function layout(program) {
  if (layouts.has(program)) return layouts.get(program);
  const cloud = gl.getUniformLocation(program, 'cloudDetail');
  const indices = gl.getUniformIndices(program, ['coastDetail', 'landKey']);
  let land;
  if (indices.every(i => i !== gl.INVALID_INDEX)) {
    const [block] = gl.getActiveUniforms(program, indices, gl.UNIFORM_BLOCK_INDEX);
    const [coast, key] = gl.getActiveUniforms(program, indices, gl.UNIFORM_OFFSET);
    land = { block, coast, key };
  }
  layouts.set(program, { cloud, land });
  return layouts.get(program);
}
const states = [];
let firstSky, firstLand, sample;
function observe() {
  if (sample && (!sample.sky || !sample.land) && !gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)) {
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    const { cloud, land } = layout(program);
    if (cloud && !sample.sky) {
      sample.sky = program;
      sample.cloudDetail = gl.getUniform(program, cloud);
    }
    if (land && !sample.land) {
      const target = gl.UNIFORM_BUFFER;
      const slot = gl.getActiveUniformBlockParameter(program, land.block, gl.UNIFORM_BLOCK_BINDING);
      const previous = gl.getParameter(gl.UNIFORM_BUFFER_BINDING);
      const start = gl.getIndexedParameter(gl.UNIFORM_BUFFER_START, slot);
      gl.bindBuffer(target, gl.getIndexedParameter(gl.UNIFORM_BUFFER_BINDING, slot));
      try {
        const value = new Float32Array(1);
        gl.getBufferSubData(target, start + land.coast, value);
        sample.coastDetail = value[0];
        gl.getBufferSubData(target, start + land.key + 3 * value.BYTES_PER_ELEMENT, value);
        sample.ridgeStrength = value[0];
        sample.land = program;
      } finally {
        gl.bindBuffer(target, previous);
      }
    }
  }
}
gl.drawElements = function (...args) {
  observe();
  return draw.apply(this, args);
};
gl.drawElementsInstanced = function (...args) {
  observe();
  return instanced.apply(this, args);
};
try {
  for (const quality of ['medium', 'low', 'high', 'medium']) {
    c.setQuality(quality);
    await c.nextFrames(4);
    sample = {};
    for (let frame = 0; frame < 10 && (!sample.sky || !sample.land); frame++) await c.nextFrames(1);
    const { sky, land, cloudDetail, coastDetail, ridgeStrength } = sample;
    sample = null;
    if (!sky || !land) throw Error('Missing scenery draw at ' + quality + ': sky=' + !!sky + ', land=' + !!land);
    firstSky ??= sky;
    firstLand ??= land;
    states.push({ quality, cloudDetail, coastDetail, ridgeStrength, samePrograms: sky === firstSky && land === firstLand });
  }
  return states;
} finally {
  gl.drawElements = draw;
  gl.drawElementsInstanced = instanced;
}
