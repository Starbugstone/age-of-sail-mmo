/** Runs one protocol-model exploration off the main thread, so the test file can run several at once. */
import { parentPort, workerData } from 'node:worker_threads';
import { explore } from './explore.mjs';
import { initialState, nextSteps } from './protocol-model.mjs';

const result = explore({ initial: initialState(workerData), next: nextSteps(workerData) });
parentPort.postMessage({ ...result, violations: [...result.violations] });
