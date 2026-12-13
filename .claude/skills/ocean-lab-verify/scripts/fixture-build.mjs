// benchmarkSampler builds its own production bundle. Adapt its test setup in this process
// only. Never change the game modules, the timed operations or the measured results.
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const entry = pathToFileURL(process.argv[1]).href;
function replaceOnce(source, marker, replacement) {
  if (source.split(marker).length !== 2) throw new Error('Review the sampler adapter for ' + marker);
  return source.replace(marker, replacement);
}

registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (url !== entry) return result;
    const source = replaceOnce(result.source.toString(), 'const config = {', "const config = { mode: 'fixtures',");
    // contracts/src/wildlifeBudgets.ts reserves 8 of Medium's 48 samples for rendering.
    // This probe runs motion alone. Require full saturation, the observed flock size
    // and the original spatial spread. Fail closed if the upstream probe changes.
    console.error('Sampler fixture: Medium motion only, 34 poses, 40 motion samples + 8 reserved for rendering.');
    return {
      ...result,
      source: replaceOnce(
        source,
        'coordinates.length !== 48 || visitedCells < 4',
        'fixture.sampleBudget !== 40 || coordinates.length !== fixture.sampleBudget || fixture.animals !== 34 || visitedCells < 4',
      ),
    };
  },
});
